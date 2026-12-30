import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { decimal, exportable, sendCsv } from '../../core/csv.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, conflict } from '../../core/errors.js';
import { membersWith, notify } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Activity, Contact, Customer, Deal, Lead, Project } from '../../models/index.js';
import { DEAL_STAGES, OPEN_STAGES } from '../../models/crm.js';
import { canOpenProject } from '../erp/access.js';
import { today } from '../erp/invoice-view.js';
import { assertCurrent, findCustomer, findDeal, lock, notifyAssigned, ownFilter, person, resolveOwner } from './access.js';

/** Default chance of winning at each stage. Open deals can override it. */
export const PROBABILITY = { qualification: 20, proposal: 50, negotiation: 75, won: 100, lost: 0 };
const PER_STAGE = 100;

export const dealFields = {
  title: z.string().trim().min(2, 'Enter at least 2 characters').max(150),
  amount: s.money,
  expectedCloseDate: s.calendarDate.nullable().default(null),
};
const updateBody = z.object({
  ...dealFields,
  probability: z.int('Enter a whole number').min(0).max(100, 'Enter 0 to 100'),
  ownerId: s.objectId.optional(),
});
const stageBody = z.discriminatedUnion('stage', [
  ...OPEN_STAGES.map((stage) => z.object({ stage: z.literal(stage) })),
  // customerId links an existing customer. Without it, one is created from the lead.
  z.object({ stage: z.literal('won'), customerId: s.objectId.nullable().default(null) }),
  z.object({ stage: z.literal('lost'), lostReason: s.text(300).min(1, 'Say why the deal was lost') }),
]);

const refs = [
  { path: 'ownerId', select: 'name' },
  { path: 'leadId', select: 'name company email' },
  { path: 'customerId', select: 'name email' },
];
/** The earliest unfinished activity planned for each open deal, by deal id. Includes those planned on its lead, as the deal's history does. */
async function nextSteps(deals) {
  const open = deals.filter((d) => OPEN_STAGES.includes(d.stage));
  if (open.length === 0) return new Map();
  const leadOf = (d) => d.leadId?._id ?? d.leadId;
  const planned = await Activity.aggregate([
    {
      $match: {
        completedAt: null,
        type: { $ne: 'note' },
        dueAt: { $ne: null },
        $or: [{ dealId: { $in: open.map((d) => d._id) } }, { leadId: { $in: open.map(leadOf).filter(Boolean) } }],
      },
    },
    { $sort: { dueAt: 1, _id: 1 } },
    { $group: { _id: { $ifNull: ['$dealId', '$leadId'] }, first: { $first: { id: '$_id', type: '$type', subject: '$subject', dueAt: '$dueAt' } } } },
  ]);
  const first = new Map(planned.map((p) => [String(p._id), p.first]));
  const now = new Date();
  return new Map(
    open.map((d) => {
      const [step] = [first.get(d.id), first.get(String(leadOf(d)))].filter(Boolean).sort((a, b) => a.dueAt - b.dueAt);
      return [d.id, step ? { ...step, overdue: step.dueAt < now } : null];
    }),
  );
}

const present = (req, d, steps) => ({
  id: d.id,
  version: d.__v ?? 0,
  title: d.title,
  lead: d.leadId && { id: d.leadId.id, name: d.leadId.name, company: d.leadId.company, email: d.leadId.email },
  customer: d.customerId && { id: d.customerId.id, name: d.customerId.name, email: d.customerId.email },
  owner: person(d.ownerId),
  amount: d.amount,
  currency: d.currency,
  stage: d.stage,
  probability: d.probability,
  expectedCloseDate: d.expectedCloseDate,
  closeOverdue: OPEN_STAGES.includes(d.stage) && Boolean(d.expectedCloseDate) && d.expectedCloseDate < today(req),
  nextStep: steps.get(d.id) ?? null,
  lostReason: d.lostReason,
  closedAt: d.closedAt,
  createdAt: d.createdAt,
});
const respond = async (req, deal) => {
  await deal.populate(refs);
  return { deal: present(req, deal, await nextSteps([deal])) };
};

/** Finds or creates the customer behind a won deal. Runs inside the winning transaction. */
async function customerForWin(req, deal, customerId) {
  if (deal.customerId) return deal.customerId;
  if (customerId) {
    const customer = await findCustomer(req, customerId).catch((err) => {
      throw err.status === 404 ? badRequest('INVALID_CUSTOMER', 'Choose a customer from this workspace.') : err;
    });
    await lock(Customer, customer._id, 'Customer');
    return customer._id;
  }
  const lead = await Lead.findById(deal.leadId);
  const [customer] = await Customer.create([
    { name: lead.company || lead.name, email: lead.email, phone: lead.phone, ownerId: deal.ownerId },
  ]);
  if (lead.company) {
    await Contact.create([{ customerId: customer._id, name: lead.name, email: lead.email, phone: lead.phone }]);
  }
  await recordAudit('customer.created', { targetType: 'Customer', targetId: customer._id, metadata: { name: customer.name } });
  return customer._id;
}

const router = Router();

/** The pipeline: the most recent deals of each stage, with totals over all of them. */
router.get('/', validate({ query: z.object({ ...exportable, ownerId: s.objectId.optional() }) }), async (req, res) => {
  const { ownerId, format } = req.valid.query;
  const filter = { $and: [ownFilter(req), ownerId ? { ownerId: new mongoose.Types.ObjectId(ownerId) } : {}] };
  if (format === 'csv') {
    return sendCsv(req, res, 'deals', Deal.find(filter).sort('-updatedAt -_id').populate(refs), {
      Deal: (d) => d.title, Customer: (d) => d.customerId?.name ?? (d.leadId?.company || d.leadId?.name), Stage: (d) => d.stage, Amount: (d) => decimal(d.amount, d.currency), Currency: (d) => d.currency,
      'Probability %': (d) => d.probability, 'Expected close': (d) => d.expectedCloseDate, 'Lost reason': (d) => d.lostReason, Owner: (d) => d.ownerId?.name, Added: (d) => d.createdAt, Closed: (d) => d.closedAt,
    });
  }
  const [totals, ...columns] = await Promise.all([
    Deal.aggregate([
      { $match: filter },
      { $group: { _id: { stage: '$stage', currency: '$currency' }, count: { $sum: 1 }, amount: { $sum: '$amount' } } },
      { $sort: { '_id.currency': 1 } },
    ]),
    ...DEAL_STAGES.map((stage) =>
      Deal.find({ ...filter, stage }).sort('-updatedAt').limit(PER_STAGE).populate(refs),
    ),
  ]);
  const steps = await nextSteps(columns.flat());
  return res.json({
    stages: DEAL_STAGES.map((stage, i) => {
      const own = totals.filter((t) => t._id.stage === stage);
      return {
        stage,
        count: own.reduce((sum, t) => sum + t.count, 0),
        totals: own.map((t) => ({ currency: t._id.currency, amount: t.amount })),
        items: columns[i].map((d) => present(req, d, steps)),
      };
    }),
  });
});

router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  const deal = await findDeal(req, req.valid.params.id);
  const project = await Project.findOne({ dealId: deal._id });
  res.json({
    ...(await respond(req, deal)),
    project: project && {
      id: project.id,
      number: project.number,
      name: project.name,
      status: project.status,
      canOpen: canOpenProject(req, project),
    },
  });
});

/** Starts a deal with an existing customer. Deals from leads come from lead conversion. */
router.post(
  '/',
  can('crm.write'),
  validate({ body: z.object({ ...dealFields, customerId: s.objectId, ownerId: s.objectId.optional() }) }),
  async (req, res) => {
    const ownerId = await resolveOwner(req, req.valid.body.ownerId);
    const deal = await inTransaction(async () => {
      const customer = await findCustomer(req, req.valid.body.customerId).catch((err) => {
        throw err.status === 404 ? badRequest('INVALID_CUSTOMER', 'Choose a customer from this workspace.') : err;
      });
      await lock(Customer, customer._id, 'Customer');
      const [created] = await Deal.create([
        {
          ...req.valid.body,
          ownerId,
          currency: req.auth.organization.settings.currency,
          probability: PROBABILITY.qualification,
        },
      ]);
      await recordAudit('deal.created', { targetType: 'Deal', targetId: created._id, metadata: { name: created.title } });
      await notifyAssigned(req, ownerId, `You were assigned the deal ${created.title}.`, `/app/crm/deals/${created.id}`);
      return created;
    });
    res.status(201).json(await respond(req, deal));
  },
);

router.put('/:id', can('crm.write'), validate({ params: s.idParams, body: updateBody }), async (req, res) => {
  const deal = await inTransaction(async () => {
    const found = await findDeal(req, req.valid.params.id);
    if (!OPEN_STAGES.includes(found.stage)) throw conflict('DEAL_CLOSED', 'Reopen this deal before editing it.');
    const previous = found.ownerId;
    const ownerId = await resolveOwner(req, req.valid.body.ownerId, previous);
    assertCurrent(req, found);
    found.set({ ...req.valid.body, ownerId });
    await found.save();
    if (!previous.equals(ownerId)) {
      await Activity.updateMany({ dealId: found._id, assigneeId: previous, completedAt: null }, { assigneeId: ownerId });
      await notifyAssigned(req, ownerId, `You were assigned the deal ${found.title}.`, `/app/crm/deals/${found.id}`);
    }
    await recordAudit('deal.updated', { targetType: 'Deal', targetId: found._id, metadata: { name: found.title } });
    return found;
  });
  res.json(await respond(req, deal));
});

router.patch('/:id/stage', can('crm.write'), validate({ params: s.idParams, body: stageBody }), async (req, res) => {
  const { stage, customerId, lostReason = '' } = req.valid.body;
  const deal = await inTransaction(async () => {
    const reachable = await findDeal(req, req.valid.params.id);
    // Serializes concurrent changes, so winning twice cannot create two customers.
    await lock(Deal, reachable._id, 'Deal');
    const found = await Deal.findById(reachable._id);
    if (found.stage === stage) return found;
    const from = found.stage;
    if (!OPEN_STAGES.includes(from) && !OPEN_STAGES.includes(stage)) {
      throw conflict('DEAL_CLOSED', 'Reopen this deal before changing its outcome.');
    }
    if (from === 'won' && (await Project.exists({ dealId: found._id }))) {
      throw conflict('DEAL_HAS_PROJECT', 'A project was started from this deal, so it must stay won.');
    }
    if (stage === 'won') found.customerId = await customerForWin(req, found, customerId);
    found.set({
      stage,
      probability: PROBABILITY[stage],
      lostReason,
      closedAt: OPEN_STAGES.includes(stage) ? null : new Date(),
    });
    await found.save();
    await recordAudit('deal.stage_changed', {
      targetType: 'Deal',
      targetId: found._id,
      metadata: { name: found.title, from, to: stage },
    });
    if (stage === 'won') {
      const managers = await membersWith('erp.projects');
      await notify(req, managers.map((m) => m.userId._id), 'erp.deal_won', `${found.title} was won and can start as a project.`, '/app/erp/projects');
    }
    return found;
  });
  res.json(await respond(req, deal));
});

export default router;
