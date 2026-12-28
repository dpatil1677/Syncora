import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { decimal, exportable, sendCsv } from '../../core/csv.js';
import { inTransaction } from '../../core/db.js';
import { renderDocument, sendPdf } from '../../core/document-pdf.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { checkedTotals, fieldProblem, issuerOf, lineItems } from '../../core/line-items.js';
import { sendInvoice } from '../../core/mailer.js';
import { formatCalendarDate, formatMoney } from '../../core/money.js';
import { assertCurrent, lock, nextNumber, searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Customer, Invoice, Milestone, Payment, Project } from '../../models/index.js';
import { PAYMENT_METHODS } from '../../models/erp.js';
import { bills, findProject, viaProjects } from './access.js';
import { invoiceSummary, presentInvoice, stateFilter, today } from './invoice-view.js';
import { paymentRefs, presentPayment } from './payments.js';

const fields = {
  items: lineItems,
  dueDate: s.calendarDate,
  notes: s.text(3000).default(''),
};
const paymentBody = z.object({
  requestKey: z.uuid('Invalid request key'),
  amount: s.money.min(1, 'Enter an amount above 0'),
  receivedOn: s.calendarDate,
  method: z.enum(PAYMENT_METHODS),
  reference: s.text(100).default(''),
});
const reasonBody = z.object({ reason: s.text(300).min(1, 'Give a reason') });

function totalsFor(req, { items, dueDate }) {
  if (dueDate < today(req)) throw fieldProblem('dueDate', 'Choose today or a later date');
  const totals = checkedTotals(items);
  if (totals.total === 0) throw fieldProblem('items', 'The total must be above 0');
  return totals;
}

const refs = [
  { path: 'customerId', select: 'name email' },
  { path: 'projectId', select: 'name' },
];
const detailRefs = [...refs, { path: 'milestoneId', select: 'name' }];

const audit = (event, invoice, metadata) =>
  recordAudit(event, {
    targetType: 'Invoice',
    targetId: invoice._id,
    metadata: { name: invoice.number ?? 'Draft invoice', ...metadata },
  });
const amountOf = (minor, invoice) => formatMoney(minor, invoice.currency);

/** An invoice is reachable when its project is. */
async function findInvoice(req, id) {
  const invoice = await Invoice.findById(id);
  if (!invoice) throw notFound('Invoice');
  await findProject(req, invoice.projectId).catch((err) => {
    throw err.status === 404 ? notFound('Invoice') : err;
  });
  return invoice;
}

/** Locks an invoice, so issuing, paying and voiding it happen one after the other. */
async function lockInvoice(req, id) {
  const { _id } = await findInvoice(req, id);
  await lock(Invoice, _id, 'Invoice');
  return Invoice.findById(_id);
}

const respond = async (invoice, req) => {
  await invoice.populate(detailRefs);
  const payments = await Payment.find({ invoiceId: invoice._id }).sort('receivedOn createdAt').populate(paymentRefs);
  return { invoice: { ...presentInvoice(invoice, req), canBill: bills(req) }, payments: payments.map(presentPayment) };
};

/** Who issues and receives the invoice. Frozen when issued, current details while it is a draft. */
async function partiesOf(invoice, organization) {
  if (invoice.status !== 'draft') return { issuer: invoice.issuer, recipient: invoice.recipient };
  const { name, email, phone, address } = await Customer.findById(invoice.customerId);
  return { issuer: issuerOf(organization), recipient: { name, email, phone, address } };
}

async function pdfOf(invoice, req) {
  const { organization } = req.auth;
  const paid = invoice.total - invoice.balance;
  return renderDocument({
    title: 'Invoice',
    document: invoice,
    warning: { draft: 'Draft, not yet issued', void: 'Void, no payment is due' }[invoice.status],
    dates: { Date: invoice.issuedOn ?? today(req), 'Due date': invoice.dueDate },
    recipientLabel: 'Billed to',
    settlement: invoice.status === 'issued' && paid > 0 ? [['Paid', paid], ['Balance due', invoice.balance]] : [],
    ...(await partiesOf(invoice, organization)),
  });
}

export default function invoiceRoutes(limiters) {
  const router = Router();
  const read = can('erp.billing', 'erp.projects');
  const write = can('erp.billing');

  router.get(
    '/',
    read,
    validate({
      query: s.pageQuery.extend({
        ...exportable,
        q: s.text(100).default(''),
        state: z.enum(['draft', 'outstanding', 'overdue', 'paid', 'void']).optional(),
      }),
    }),
    async (req, res) => {
      const { page, limit, q, state, format } = req.valid.query;
      const byCustomer = q ? { customerId: { $in: await Customer.distinct('_id', searchFilter(q, ['name'])) } } : {};
      const filter = {
        $and: [await viaProjects(req), q ? { $or: [searchFilter(q, ['number']), byCustomer] } : {}, stateFilter(state, today(req))],
      };
      if (format === 'csv') {
        return sendCsv(req, res, 'invoices', Invoice.find(filter).sort('-createdAt -_id').populate(refs), {
          Number: (i) => i.number ?? 'Draft', State: (i) => invoiceSummary(i, req).state, Customer: (i) => i.recipient?.name ?? i.customerId?.name, Project: (i) => i.projectId?.name, Issued: (i) => i.issuedOn, Due: (i) => i.dueDate,
          'Before tax': (i) => decimal(i.subtotal, i.currency), Tax: (i) => decimal(i.tax, i.currency), Total: (i) => decimal(i.total, i.currency), Balance: (i) => decimal(i.balance, i.currency), Currency: (i) => i.currency,
        });
      }
      const [items, total] = await Promise.all([
        Invoice.find(filter).sort('-createdAt -_id').skip((page - 1) * limit).limit(limit).populate(refs),
        Invoice.countDocuments(filter),
      ]);
      return res.json({ page, limit, total, items: items.map((i) => invoiceSummary(i, req)) });
    },
  );

  router.get('/:id', read, validate({ params: s.idParams }), async (req, res) => {
    res.json(await respond(await findInvoice(req, req.valid.params.id), req));
  });

  router.get('/:id/pdf', read, validate({ params: s.idParams }), async (req, res) => {
    const invoice = await findInvoice(req, req.valid.params.id);
    sendPdf(res, invoice.number ?? 'Draft-invoice', await pdfOf(invoice, req));
  });

  router.post(
    '/',
    write,
    validate({ body: z.object({ ...fields, projectId: s.objectId, milestoneId: s.objectId.nullable().default(null) }) }),
    async (req, res) => {
      const { projectId, milestoneId, ...content } = req.valid.body;
      const totals = totalsFor(req, content);
      const invoice = await inTransaction(async () => {
        // The lock also covers milestone approval, so one milestone cannot be billed twice.
        await lock(Project, projectId, 'Project');
        const project = await findProject(req, projectId);
        if (milestoneId) {
          const milestone = await Milestone.findOne({ _id: milestoneId, projectId: project._id });
          if (!milestone) throw badRequest('INVALID_MILESTONE', 'Choose a milestone of this project.');
          if (milestone.status !== 'approved') throw conflict('NOT_APPROVED', 'Approve this milestone before invoicing it.');
          if (await Invoice.exists({ milestoneId, status: { $ne: 'void' } })) {
            throw conflict('MILESTONE_INVOICED', 'This milestone already has an invoice.');
          }
        }
        const [created] = await Invoice.create([
          { ...content, ...totals, milestoneId, projectId: project._id, customerId: project.customerId, currency: project.currency },
        ]);
        await audit('invoice.created', created, { total: amountOf(created.total, created) });
        return created;
      });
      res.status(201).json(await respond(invoice, req));
    },
  );

  router.put('/:id', write, validate({ params: s.idParams, body: z.object(fields) }), async (req, res) => {
    const totals = totalsFor(req, req.valid.body);
    const invoice = await inTransaction(async () => {
      const found = await lockInvoice(req, req.valid.params.id);
      if (found.status !== 'draft') throw conflict('INVOICE_LOCKED', 'An issued invoice cannot change. Void it and create a new one.');
      assertCurrent(req, found);
      found.set({ ...req.valid.body, ...totals });
      await found.save();
      await audit('invoice.updated', found, { total: amountOf(found.total, found) });
      return found;
    });
    res.json(await respond(invoice, req));
  });

  router.delete('/:id', write, validate({ params: s.idParams }), async (req, res) => {
    await inTransaction(async () => {
      const found = await lockInvoice(req, req.valid.params.id);
      if (found.status !== 'draft') throw conflict('INVOICE_LOCKED', 'Only drafts can be deleted. Void this invoice instead.');
      await Invoice.deleteOne({ _id: found._id });
      await audit('invoice.deleted', found, { total: amountOf(found.total, found) });
    });
    res.status(204).end();
  });

  /** Issues a draft, and emails the PDF when an address is given. An issued invoice can be emailed again. */
  router.post(
    '/:id/issue',
    write,
    limiters.email,
    validate({ params: s.idParams, body: z.object({ email: s.email.nullable().default(null) }) }),
    async (req, res) => {
      const { organization, user } = req.auth;
      const { email } = req.valid.body;
      const invoice = await inTransaction(async () => {
        const found = await lockInvoice(req, req.valid.params.id);
        if (found.status === 'void') throw conflict('INVOICE_VOID', 'This invoice is void.');
        const issuing = found.status === 'draft';
        if (issuing) {
          if (found.dueDate < today(req)) throw conflict('DUE_DATE_PASSED', 'The due date has passed. Edit the draft and choose a later one.');
          found.set({
            ...(await partiesOf(found, organization)),
            number: await nextNumber(req, 'invoice', 'INV'),
            status: 'issued',
            balance: found.total,
            issuedOn: today(req),
          });
          await found.save();
        }
        await audit(issuing ? 'invoice.issued' : 'invoice.emailed', found, email && { sentTo: email });
        return found;
      });
      const emailed =
        email &&
        (await sendInvoice({
          to: email,
          replyTo: organization.contact?.email || user.email,
          organizationName: invoice.issuer.name,
          number: invoice.number,
          balance: amountOf(invoice.balance, invoice),
          dueDate: formatCalendarDate(invoice.dueDate),
          pdf: await pdfOf(invoice, req),
        }));
      res.json({ ...(await respond(invoice, req)), emailed });
    },
  );

  /** Cancels an issued invoice but keeps it on record. Its milestone can then be invoiced again. */
  router.post('/:id/void', write, validate({ params: s.idParams, body: reasonBody }), async (req, res) => {
    const { reason } = req.valid.body;
    const invoice = await inTransaction(async () => {
      const found = await lockInvoice(req, req.valid.params.id);
      if (found.status !== 'issued') throw conflict('NOT_ISSUED', 'Only an issued invoice can be voided.');
      if (found.balance !== found.total) throw conflict('INVOICE_HAS_PAYMENTS', 'Reverse the payments on this invoice first.');
      found.set({ status: 'void', balance: 0, voidReason: reason });
      await found.save();
      await audit('invoice.voided', found, { reason });
      return found;
    });
    res.json(await respond(invoice, req));
  });

  /** Records money received, up to the balance. Repeating a request with the same key changes nothing. */
  router.post('/:id/payments', write, validate({ params: s.idParams, body: paymentBody }), async (req, res) => {
    const { amount, requestKey, receivedOn } = req.valid.body;
    if (receivedOn > today(req)) throw fieldProblem('receivedOn', 'Choose today or an earlier date');
    const invoice = await inTransaction(async () => {
      const found = await lockInvoice(req, req.valid.params.id);
      const repeated = await Payment.findOne({ requestKey });
      if (repeated) {
        if (!repeated.invoiceId.equals(found._id)) throw conflict('REQUEST_KEY_USED', 'Reload the page and try again.');
        return found;
      }
      if (found.status !== 'issued') throw conflict('NOT_ISSUED', 'Issue this invoice before recording payments.');
      if (amount > found.balance) throw fieldProblem('amount', `Enter at most the balance of ${amountOf(found.balance, found)}`);
      await Payment.create([{ ...req.valid.body, invoiceId: found._id, currency: found.currency, recordedById: req.auth.user._id }]);
      found.balance -= amount;
      await found.save();
      await audit('payment.recorded', found, { amount: amountOf(amount, found) });
      return found;
    });
    res.status(201).json(await respond(invoice, req));
  });

  /** Corrects a mistaken receipt. The entry stays visible, and the amount is owed again. */
  router.post(
    '/:id/payments/:paymentId/reverse',
    write,
    validate({ params: s.idParams.extend({ paymentId: s.objectId }), body: reasonBody }),
    async (req, res) => {
      const { id, paymentId } = req.valid.params;
      const { reason } = req.valid.body;
      const invoice = await inTransaction(async () => {
        const found = await lockInvoice(req, id);
        const payment = await Payment.findOne({ _id: paymentId, invoiceId: found._id });
        if (!payment) throw notFound('Payment');
        if (payment.reversedAt) throw conflict('ALREADY_REVERSED', 'This payment was already reversed.');
        payment.set({ reversedAt: new Date(), reversalReason: reason });
        await payment.save();
        found.balance += payment.amount;
        await found.save();
        await audit('payment.reversed', found, { amount: amountOf(payment.amount, found), reason });
        return found;
      });
      res.json(await respond(invoice, req));
    },
  );

  return router;
}
