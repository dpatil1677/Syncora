import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { exportable, sendCsv } from '../../core/csv.js';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Activity, Contact, Customer, Deal, Invoice, Project, Quotation, Ticket } from '../../models/index.js';
import { canOpenProject } from '../erp/access.js';
import { invoiceSummary } from '../erp/invoice-view.js';
import {
  assertCurrent, customerFilter, findCustomer, lock, notifyAssigned, person, resolveOwner, searchFilter, seesAll,
} from './access.js';

const customerBody = z.object({
  name: s.organizationName,
  email: s.optional(s.email).default(''),
  phone: s.optional(s.phone).default(''),
  website: s.optional(s.httpsUrl).default(''),
  address: s.text(300).default(''),
  ownerId: s.objectId.optional(),
});
const contactBody = z.object({
  name: s.personName,
  title: s.text(80).default(''),
  email: s.optional(s.email).default(''),
  phone: s.optional(s.phone).default(''),
});
const listQuery = s.pageQuery.extend({ ...exportable, q: s.text(100).default('') });

const presentCustomer = (c) => ({
  id: c.id,
  version: c.__v ?? 0,
  name: c.name,
  email: c.email,
  phone: c.phone,
  website: c.website,
  address: c.address,
  owner: person(c.ownerId),
  createdAt: c.createdAt,
});
const presentContact = (c) => ({
  id: c.id,
  version: c.__v ?? 0,
  name: c.name,
  title: c.title,
  email: c.email,
  phone: c.phone,
  customer: c.customerId?.name ? { id: c.customerId.id, name: c.customerId.name } : undefined,
});

export const customers = Router();

customers.get('/', validate({ query: listQuery }), async (req, res) => {
  const { page, limit, q, format } = req.valid.query;
  const filter = { $and: [await customerFilter(req), searchFilter(q, ['name', 'email', 'phone'])] };
  if (format === 'csv') {
    return sendCsv(req, res, 'customers', Customer.find(filter).sort('name _id').populate('ownerId', 'name'), {
      Name: (c) => c.name, Email: (c) => c.email, Phone: (c) => c.phone, Website: (c) => c.website, Address: (c) => c.address, Owner: (c) => c.ownerId?.name, Added: (c) => c.createdAt,
    });
  }
  const [items, total] = await Promise.all([
    Customer.find(filter).sort('name _id').skip((page - 1) * limit).limit(limit).populate('ownerId', 'name'),
    Customer.countDocuments(filter),
  ]);
  return res.json({ page, limit, total, items: items.map(presentCustomer) });
});

/** Complete history: every deal, quotation, ticket, project and issued invoice, including those owned by colleagues. */
customers.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  const customer = await findCustomer(req, req.valid.params.id);
  await customer.populate('ownerId', 'name');
  const [contacts, deals, tickets, projects, invoices] = await Promise.all([
    Contact.find({ customerId: customer._id }).sort('name'),
    Deal.find({ customerId: customer._id }).sort('-createdAt').populate('ownerId', 'name'),
    Ticket.find({ customerId: customer._id }).sort('-createdAt').populate('assigneeId', 'name'),
    Project.find({ customerId: customer._id }).sort('-createdAt'),
    // Drafts are internal to billing until they are issued.
    Invoice.find({ customerId: customer._id, status: { $ne: 'draft' } }).sort('-createdAt'),
  ]);
  const openProjects = new Set(projects.filter((p) => canOpenProject(req, p)).map((p) => p.id));
  const quotations = await Quotation.find({ dealId: { $in: deals.map((d) => d._id) } }).sort('-createdAt');
  const canOpen = (deal) => seesAll(req) || deal.ownerId?._id.equals(req.auth.user._id);
  const openDeals = new Set(deals.filter(canOpen).map((d) => d.id));
  res.json({
    customer: presentCustomer(customer),
    contacts: contacts.map(presentContact),
    deals: deals.map((d) => ({
      id: d.id,
      title: d.title,
      stage: d.stage,
      amount: d.amount,
      currency: d.currency,
      owner: person(d.ownerId),
      canOpen: openDeals.has(d.id),
    })),
    tickets: tickets.map((t) => ({
      id: t.id,
      number: t.number,
      subject: t.subject,
      priority: t.priority,
      status: t.status,
      assignee: person(t.assigneeId),
    })),
    projects: projects.map((p) => ({ id: p.id, number: p.number, name: p.name, status: p.status, canOpen: openProjects.has(p.id) })),
    invoices: invoices.map((i) => ({ ...invoiceSummary(i, req), canOpen: openProjects.has(String(i.projectId)) })),
    quotations: quotations.map((q) => ({
      id: q.id,
      number: q.number,
      status: q.status,
      total: q.total,
      currency: q.currency,
      canOpen: openDeals.has(String(q.dealId)),
    })),
  });
});

customers.post('/', can('crm.write'), validate({ body: customerBody }), async (req, res) => {
  const ownerId = await resolveOwner(req, req.valid.body.ownerId);
  const customer = await inTransaction(async () => {
    const [created] = await Customer.create([{ ...req.valid.body, ownerId }]);
    await recordAudit('customer.created', { targetType: 'Customer', targetId: created._id, metadata: { name: created.name } });
    await notifyAssigned(req, ownerId, `You were assigned the customer ${created.name}.`, `/app/crm/customers/${created.id}`);
    return created;
  });
  await customer.populate('ownerId', 'name');
  res.status(201).json({ customer: presentCustomer(customer) });
});

customers.put('/:id', can('crm.write'), validate({ params: s.idParams, body: customerBody }), async (req, res) => {
  const customer = await inTransaction(async () => {
    const found = await findCustomer(req, req.valid.params.id);
    const previous = found.ownerId;
    const ownerId = await resolveOwner(req, req.valid.body.ownerId, previous);
    assertCurrent(req, found);
    found.set({ ...req.valid.body, ownerId });
    await found.save();
    if (!previous.equals(ownerId)) {
      await Activity.updateMany({ customerId: found._id, assigneeId: previous, completedAt: null }, { assigneeId: ownerId });
      await notifyAssigned(req, ownerId, `You were assigned the customer ${found.name}.`, `/app/crm/customers/${found.id}`);
    }
    await recordAudit('customer.updated', { targetType: 'Customer', targetId: found._id, metadata: { name: found.name } });
    return found;
  });
  await customer.populate('ownerId', 'name');
  res.json({ customer: presentCustomer(customer) });
});

customers.delete('/:id', can('crm.write'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const customer = await findCustomer(req, req.valid.params.id);
    await lock(Customer, customer._id, 'Customer');
    if (await Deal.exists({ customerId: customer._id })) {
      throw conflict('CUSTOMER_HAS_DEALS', 'This customer has deals, so its history must stay.');
    }
    if (await Ticket.exists({ customerId: customer._id })) {
      throw conflict('CUSTOMER_HAS_TICKETS', 'This customer has support tickets, so its history must stay.');
    }
    await Contact.deleteMany({ customerId: customer._id });
    await Activity.deleteMany({ customerId: customer._id });
    await Customer.deleteOne({ _id: customer._id });
    await recordAudit('customer.deleted', { targetType: 'Customer', targetId: customer._id, metadata: { name: customer.name } });
  });
  res.status(204).end();
});

customers.post('/:id/contacts', can('crm.write'), validate({ params: s.idParams, body: contactBody }), async (req, res) => {
  const contact = await inTransaction(async () => {
    const customer = await findCustomer(req, req.valid.params.id);
    await lock(Customer, customer._id, 'Customer');
    const [created] = await Contact.create([{ ...req.valid.body, customerId: customer._id }]);
    await recordAudit('contact.created', { targetType: 'Contact', targetId: created._id, metadata: { name: created.name } });
    return created;
  });
  res.status(201).json({ contact: presentContact(contact) });
});

export const contacts = Router();

contacts.get('/', validate({ query: listQuery }), async (req, res) => {
  const { page, limit, q, format } = req.valid.query;
  const filter = searchFilter(q, ['name', 'email', 'phone', 'title']);
  if (!seesAll(req)) filter.customerId = { $in: await Customer.distinct('_id', await customerFilter(req)) };
  if (format === 'csv') {
    return sendCsv(req, res, 'contacts', Contact.find(filter).sort('name _id').populate('customerId', 'name'), {
      Name: (c) => c.name, 'Job title': (c) => c.title, Email: (c) => c.email, Phone: (c) => c.phone, Customer: (c) => c.customerId?.name,
    });
  }
  const [items, total] = await Promise.all([
    Contact.find(filter).sort('name _id').skip((page - 1) * limit).limit(limit).populate('customerId', 'name'),
    Contact.countDocuments(filter),
  ]);
  return res.json({ page, limit, total, items: items.map(presentContact) });
});

async function findContact(req, id) {
  const contact = await Contact.findById(id);
  if (!contact) throw notFound('Contact');
  const reachable = await Customer.exists({ $and: [{ _id: contact.customerId }, await customerFilter(req)] });
  if (!reachable) throw notFound('Contact');
  return contact;
}

contacts.put('/:id', can('crm.write'), validate({ params: s.idParams, body: contactBody }), async (req, res) => {
  const contact = await inTransaction(async () => {
    const found = await findContact(req, req.valid.params.id);
    assertCurrent(req, found);
    found.set(req.valid.body);
    await found.save();
    await recordAudit('contact.updated', { targetType: 'Contact', targetId: found._id, metadata: { name: found.name } });
    return found;
  });
  res.json({ contact: presentContact(contact) });
});

contacts.delete('/:id', can('crm.write'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const contact = await findContact(req, req.valid.params.id);
    await Contact.deleteOne({ _id: contact._id });
    await recordAudit('contact.deleted', { targetType: 'Contact', targetId: contact._id, metadata: { name: contact.name } });
  });
  res.status(204).end();
});
