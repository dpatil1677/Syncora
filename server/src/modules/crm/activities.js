import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { notFound } from '../../core/errors.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Activity, Deal } from '../../models/index.js';
import { ACTIVITY_TYPES } from '../../models/crm.js';
import { findCustomer, findDeal, findLead, notifyAssigned, person, seesAll } from './access.js';

const fields = z.object({
  type: z.enum(ACTIVITY_TYPES),
  subject: z.string().trim().min(1, 'Enter a subject').max(150),
  notes: s.text(3000).default(''),
  dueAt: z.iso.datetime({ offset: true, error: 'Enter a date and time' }).nullable().default(null),
});
const needsDate = (v) => v.type === 'note' || v.dueAt !== null;
const dateError = { path: ['dueAt'], message: 'Enter a date and time' };
const targetFields = { leadId: s.objectId.optional(), dealId: s.objectId.optional(), customerId: s.objectId.optional() };
const TARGETS = Object.keys(targetFields);
const oneTarget = (v) => TARGETS.filter((t) => v[t]).length === 1;

const refs = [
  { path: 'assigneeId', select: 'name' },
  { path: 'leadId', select: 'name' },
  { path: 'dealId', select: 'title' },
  { path: 'customerId', select: 'name' },
];
const aboutOf = (a) => {
  if (a.leadId) return { type: 'lead', id: a.leadId.id, name: a.leadId.name };
  if (a.dealId) return { type: 'deal', id: a.dealId.id, name: a.dealId.title };
  return { type: 'customer', id: a.customerId?.id, name: a.customerId?.name };
};
const present = (a) => ({
  id: a.id,
  type: a.type,
  subject: a.subject,
  notes: a.notes,
  dueAt: a.dueAt,
  completedAt: a.completedAt,
  createdAt: a.createdAt,
  assignee: person(a.assigneeId),
  about: aboutOf(a),
});

const findTarget = (req, { leadId, dealId, customerId }) => {
  if (leadId) return findLead(req, leadId);
  if (dealId) return findDeal(req, dealId);
  return findCustomer(req, customerId);
};

/** A record's history includes what happened before it: a deal's lead, a customer's deals and leads. */
async function historyFilter(req, target) {
  const record = await findTarget(req, target);
  if (target.leadId) return { leadId: record._id };
  if (target.dealId) return record.leadId ? { $or: [{ dealId: record._id }, { leadId: record.leadId }] } : { dealId: record._id };
  const deals = await Deal.find({ customerId: record._id }).select('leadId');
  return {
    $or: [
      { customerId: record._id },
      { dealId: { $in: deals.map((d) => d._id) } },
      { leadId: { $in: deals.map((d) => d.leadId).filter(Boolean) } },
    ],
  };
}

/** Editable by its assignee and by anyone who can open the record it is about. */
async function findActivity(req, id) {
  const activity = await Activity.findById(id);
  if (!activity) throw notFound('Activity');
  if (!seesAll(req) && !activity.assigneeId.equals(req.auth.user._id)) {
    try {
      await findTarget(req, activity);
    } catch (err) {
      throw err.status === 404 ? notFound('Activity') : err;
    }
  }
  return activity;
}

const router = Router();

router.get(
  '/',
  validate({
    query: s.pageQuery.extend({
      ...targetFields,
      view: z.enum(['open', 'overdue', 'done']).optional(),
      who: z.enum(['me', 'everyone']).default('me'),
    }),
  }),
  async (req, res) => {
    const { page, limit, view, who, ...target } = req.valid.query;
    const filter = {};
    if (TARGETS.some((t) => target[t])) filter.$and = [await historyFilter(req, target)];
    else if (who === 'me' || !seesAll(req)) filter.assigneeId = req.auth.user._id;

    // Notes are records of what happened, not something to complete.
    if (view === 'open') Object.assign(filter, { completedAt: null, type: { $ne: 'note' } });
    if (view === 'overdue') Object.assign(filter, { completedAt: null, type: { $ne: 'note' }, dueAt: { $lt: new Date() } });
    if (view === 'done') filter.completedAt = { $ne: null };
    const order = view === 'open' || view === 'overdue' ? 'dueAt _id' : '-createdAt -_id';
    const [items, total] = await Promise.all([
      Activity.find(filter).sort(order).skip((page - 1) * limit).limit(limit).populate(refs),
      Activity.countDocuments(filter),
    ]);
    res.json({ page, limit, total, items: items.map(present) });
  },
);

router.post(
  '/',
  can('crm.write'),
  validate({
    body: fields
      .extend(targetFields)
      .refine(needsDate, dateError)
      .refine(oneTarget, { message: 'Choose one lead, deal or customer' }),
  }),
  async (req, res) => {
    const activity = await inTransaction(async () => {
      const target = await findTarget(req, req.valid.body);
      // Planned work goes to the record's owner. A note belongs to whoever wrote it.
      const assigneeId = req.valid.body.type === 'note' ? req.auth.user._id : target.ownerId;
      const [created] = await Activity.create([{ ...req.valid.body, assigneeId }]);
      await recordAudit('activity.created', { targetType: 'Activity', targetId: created._id, metadata: { name: created.subject } });
      const { leadId, dealId } = req.valid.body;
      const kind = leadId ? 'leads' : dealId ? 'deals' : 'customers';
      await notifyAssigned(req, assigneeId, `New activity for you: ${created.subject}`, `/app/crm/${kind}/${target.id}`);
      return created;
    });
    await activity.populate(refs);
    res.status(201).json({ activity: present(activity) });
  },
);

router.put(
  '/:id',
  can('crm.write'),
  validate({ params: s.idParams, body: fields.refine(needsDate, dateError) }),
  async (req, res) => {
    const activity = await inTransaction(async () => {
      const found = await findActivity(req, req.valid.params.id);
      found.set(req.valid.body);
      if (found.isModified('dueAt')) found.remindedAt = null;
      await found.save();
      await recordAudit('activity.updated', { targetType: 'Activity', targetId: found._id, metadata: { name: found.subject } });
      return found;
    });
    await activity.populate(refs);
    res.json({ activity: present(activity) });
  },
);

router.patch(
  '/:id/completion',
  can('crm.write'),
  validate({ params: s.idParams, body: z.object({ completed: z.boolean() }) }),
  async (req, res) => {
    const activity = await inTransaction(async () => {
      const found = await findActivity(req, req.valid.params.id);
      const { completed } = req.valid.body;
      if (Boolean(found.completedAt) === completed) return found;
      found.completedAt = completed ? new Date() : null;
      await found.save();
      await recordAudit(completed ? 'activity.completed' : 'activity.reopened', {
        targetType: 'Activity',
        targetId: found._id,
        metadata: { name: found.subject },
      });
      return found;
    });
    await activity.populate(refs);
    res.json({ activity: present(activity) });
  },
);

router.delete('/:id', can('crm.write'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const activity = await findActivity(req, req.valid.params.id);
    await Activity.deleteOne({ _id: activity._id });
    await recordAudit('activity.deleted', { targetType: 'Activity', targetId: activity._id, metadata: { name: activity.subject } });
  });
  res.status(204).end();
});

export default router;
