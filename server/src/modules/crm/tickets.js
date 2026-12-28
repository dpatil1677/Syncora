import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { exportable, sendCsv } from '../../core/csv.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Customer, Ticket, TicketReply } from '../../models/index.js';
import { REPLY_KINDS, TICKET_PRIORITIES, TICKET_STATUSES } from '../../models/crm.js';
import {
  assertCurrent, customerFilter, findCustomer, lock, nextNumber, notifyAssigned, person, resolveOwner, searchFilter, seesAll,
} from './access.js';

const fields = {
  subject: z.string().trim().min(2, 'Enter at least 2 characters').max(150),
  description: s.text(5000).default(''),
  priority: z.enum(TICKET_PRIORITIES).default('normal'),
  assigneeId: s.objectId.optional(),
};
const statusBody = z.discriminatedUnion('status', [
  ...TICKET_STATUSES.filter((x) => x !== 'resolved').map((status) => z.object({ status: z.literal(status) })),
  z.object({ status: z.literal('resolved'), resolution: s.text(3000).min(1, 'Describe how this was resolved') }),
]);

const refs = [
  { path: 'assigneeId', select: 'name' },
  { path: 'customerId', select: 'name' },
];
const present = (t) => ({
  id: t.id,
  version: t.__v ?? 0,
  number: t.number,
  subject: t.subject,
  description: t.description,
  priority: t.priority,
  status: t.status,
  customer: t.customerId && { id: t.customerId.id, name: t.customerId.name },
  assignee: person(t.assigneeId),
  resolution: t.resolution,
  resolvedAt: t.resolvedAt,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});
const presentReply = (r) => ({ id: r.id, kind: r.kind, body: r.body, author: person(r.authorId), createdAt: r.createdAt });

const reachableCustomers = async (req) => Customer.distinct('_id', await customerFilter(req));

/** Tickets are open to their assignee and to anyone who can open the customer. */
export async function ticketFilter(req) {
  if (seesAll(req)) return {};
  return { $or: [{ assigneeId: req.auth.user._id }, { customerId: { $in: await reachableCustomers(req) } }] };
}
async function findTicket(req, id) {
  const ticket = await Ticket.findOne({ $and: [{ _id: id }, await ticketFilter(req)] });
  if (!ticket) throw notFound('Ticket');
  return ticket;
}
const respond = async (req, ticket) => {
  await ticket.populate(refs);
  const canOpenCustomer = await Customer.exists({ $and: [{ _id: ticket.customerId._id }, await customerFilter(req)] });
  return { ticket: { ...present(ticket), canOpenCustomer: Boolean(canOpenCustomer) } };
};
const audit = (event, ticket, metadata) =>
  recordAudit(event, { targetType: 'Ticket', targetId: ticket._id, metadata: { name: ticket.number, ...metadata } });
const notify = (req, ticket) =>
  notifyAssigned(req, ticket.assigneeId, `You were assigned ticket ${ticket.number}: ${ticket.subject}`, `/app/crm/tickets/${ticket.id}`);

const router = Router();

router.get(
  '/',
  validate({
    query: s.pageQuery.extend({
      ...exportable,
      q: s.text(100).default(''),
      // 'unresolved' covers every status that still needs work.
      status: z.enum(['unresolved', ...TICKET_STATUSES]).optional(),
      priority: z.enum(TICKET_PRIORITIES).optional(),
      who: z.enum(['me', 'everyone']).default('everyone'),
    }),
  }),
  async (req, res) => {
    const { page, limit, q, status, priority, who, format } = req.valid.query;
    const filter = {
      $and: [
        await ticketFilter(req),
        searchFilter(q, ['number', 'subject']),
        who === 'me' ? { assigneeId: req.auth.user._id } : {},
        priority ? { priority } : {},
        status ? { status: status === 'unresolved' ? { $ne: 'resolved' } : status } : {},
      ],
    };
    if (format === 'csv') {
      return sendCsv(req, res, 'tickets', Ticket.find(filter).sort('-updatedAt -_id').populate(refs), {
        Number: (t) => t.number, Subject: (t) => t.subject, Customer: (t) => t.customerId?.name, Priority: (t) => t.priority, Status: (t) => t.status, Assignee: (t) => t.assigneeId?.name, Resolution: (t) => t.resolution, Opened: (t) => t.createdAt, Resolved: (t) => t.resolvedAt,
      });
    }
    const [items, total] = await Promise.all([
      Ticket.find(filter).sort('-updatedAt -_id').skip((page - 1) * limit).limit(limit).populate(refs),
      Ticket.countDocuments(filter),
    ]);
    return res.json({ page, limit, total, items: items.map(present) });
  },
);

router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  const ticket = await findTicket(req, req.valid.params.id);
  const replies = await TicketReply.find({ ticketId: ticket._id }).sort('createdAt _id').populate('authorId', 'name');
  res.json({ ...(await respond(req, ticket)), replies: replies.map(presentReply) });
});

router.post('/', can('crm.write'), validate({ body: z.object({ ...fields, customerId: s.objectId }) }), async (req, res) => {
  const { assigneeId: requested, customerId, ...content } = req.valid.body;
  const assigneeId = await resolveOwner(req, requested);
  const ticket = await inTransaction(async () => {
    const customer = await findCustomer(req, customerId).catch((err) => {
      throw err.status === 404 ? badRequest('INVALID_CUSTOMER', 'Choose a customer from this workspace.') : err;
    });
    await lock(Customer, customer._id, 'Customer');
    const number = await nextNumber(req, 'ticket', 'T');
    const [created] = await Ticket.create([{ ...content, customerId, assigneeId, number }]);
    await audit('ticket.created', created);
    await notify(req, created);
    return created;
  });
  res.status(201).json(await respond(req, ticket));
});

router.put('/:id', can('crm.write'), validate({ params: s.idParams, body: z.object(fields) }), async (req, res) => {
  const ticket = await inTransaction(async () => {
    const found = await findTicket(req, req.valid.params.id);
    const previous = found.assigneeId;
    const assigneeId = await resolveOwner(req, req.valid.body.assigneeId, previous);
    assertCurrent(req, found);
    found.set({ ...req.valid.body, assigneeId });
    await found.save();
    if (!previous.equals(assigneeId)) await notify(req, found);
    await audit('ticket.updated', found);
    return found;
  });
  res.json(await respond(req, ticket));
});

router.patch('/:id/status', can('crm.write'), validate({ params: s.idParams, body: statusBody }), async (req, res) => {
  const { status, resolution = '' } = req.valid.body;
  const ticket = await inTransaction(async () => {
    const found = await findTicket(req, req.valid.params.id);
    if (found.status === status) return found;
    const from = found.status;
    found.set({ status, resolution, resolvedAt: status === 'resolved' ? new Date() : null });
    await found.save();
    // Reopening clears the resolution, so the audit log keeps it.
    await audit('ticket.status_changed', found, { from, to: status, ...(resolution && { resolution }) });
    return found;
  });
  res.json(await respond(req, ticket));
});

router.post(
  '/:id/replies',
  can('crm.write'),
  validate({ params: s.idParams, body: z.object({ kind: z.enum(REPLY_KINDS), body: s.text(5000).min(1, 'Write something first') }) }),
  async (req, res) => {
    const reply = await inTransaction(async () => {
      const { _id } = await findTicket(req, req.valid.params.id);
      await lock(Ticket, _id, 'Ticket');
      const ticket = await Ticket.findById(_id);
      if (ticket.status === 'resolved') throw conflict('TICKET_RESOLVED', 'Reopen this ticket before adding to it.');
      const [created] = await TicketReply.create([{ ...req.valid.body, ticketId: _id, authorId: req.auth.user._id }]);
      await audit('ticket.reply_added', ticket);
      await notifyAssigned(req, ticket.assigneeId, `New entry on ticket ${ticket.number}: ${ticket.subject}`, `/app/crm/tickets/${ticket.id}`);
      return created;
    });
    await reply.populate('authorId', 'name');
    res.status(201).json({ reply: presentReply(reply) });
  },
);

export default router;
