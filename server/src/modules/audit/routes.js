import { Router } from 'express';
import { z } from 'zod';
import { exportable, sendCsv } from '../../core/csv.js';
import { addDays, startOfDay } from '../../core/money.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { AuditLog, User } from '../../models/index.js';

const listQuery = s.pageQuery.extend({
  ...exportable,
  // The first word of an event, such as "invoice".
  area: z.string().regex(/^[a-z_]{2,40}$/).optional(),
  actorId: s.objectId.optional(),
  from: s.calendarDate.optional(),
  to: s.calendarDate.optional(),
});

const router = Router();
router.use(can('audit.read'));

/** Choices for the filters: the areas and people that appear in this log. */
router.get('/filters', async (_req, res) => {
  const [events, actors] = await Promise.all([AuditLog.distinct('event'), AuditLog.distinct('actorId')]);
  const users = await User.find({ _id: { $in: actors } }).select('name').sort('name');
  res.json({ areas: [...new Set(events.map((e) => e.split('.')[0]))].sort(), actors: users.map((u) => ({ id: u.id, name: u.name })) });
});

router.get('/', validate({ query: listQuery }), async (req, res) => {
  const { page, limit, area, actorId, from, to, format } = req.valid.query;
  const { timezone } = req.auth.organization.settings;
  const createdAt = { ...(from && { $gte: startOfDay(from, timezone) }), ...(to && { $lt: startOfDay(addDays(to, 1), timezone) }) };
  const filter = {
    ...(area && { event: new RegExp(`^${area}\\.`) }),
    ...(actorId && { actorId }),
    ...((from || to) && { createdAt }),
  };
  const find = () => AuditLog.find(filter).sort('-createdAt -_id').populate('actorId', 'name');
  if (format === 'csv') {
    return sendCsv(req, res, 'audit-log', find(), {
      When: (e) => e.createdAt, Event: (e) => e.event, By: (e) => e.actorId?.name ?? 'System', Details: (e) => (e.metadata ? JSON.stringify(e.metadata) : ''), Address: (e) => e.ip,
    });
  }
  const [entries, total] = await Promise.all([find().skip((page - 1) * limit).limit(limit), AuditLog.countDocuments(filter)]);
  return res.json({
    page,
    limit,
    total,
    items: entries.map((e) => ({ id: e.id, event: e.event, actor: e.actorId?.name ?? null, metadata: e.metadata ?? null, createdAt: e.createdAt })),
  });
});

export default router;
