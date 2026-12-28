import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { formatCalendarDate, formatMonth } from '../../core/money.js';
import { notify } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Employee, Holiday, Payroll } from '../../models/index.js';
import { recountLeave } from './calendar.js';

const present = (h) => ({ id: h.id, date: h.date, name: h.name });

/** Pay for an approved month was worked out with its holidays, so they stay as they were. */
async function assertNotPaid(date) {
  const period = date.slice(0, 7);
  if (await Payroll.exists({ period, status: 'approved' })) {
    throw conflict('MONTH_PAID', `Payroll for ${formatMonth(period)} is approved, so its holidays cannot change.`);
  }
}

/** Leave over this date is worth a different number of days now. Tells the people it belongs to. */
async function recount(req, holiday, change) {
  const changed = await recountLeave(req.auth.organization.settings, holiday.date);
  const users = await Employee.distinct('userId', { _id: { $in: changed.map((l) => l.employeeId) }, userId: { $ne: null } });
  await notify(req, users, 'leave.recounted', `${holiday.name} on ${formatCalendarDate(holiday.date)} was ${change} the holidays, so the days of your leave were counted again.`, '/app/hr/leave');
}
const audit = (event, h) => recordAudit(`holiday.${event}`, { targetType: 'Holiday', targetId: h._id, metadata: { name: h.name, date: h.date } });

const router = Router();

router.get('/', can('hr.self', 'hr.manage'), validate({ query: z.object({ year: z.string().regex(/^20\d\d$/, 'Choose a year') }) }), async (req, res) => {
  const { year } = req.valid.query;
  const items = await Holiday.find({ date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }).sort('date');
  res.json({ items: items.map(present) });
});

router.post('/', can('hr.manage'), validate({ body: z.object({ date: s.calendarDate, name: s.text(80).min(1, 'Enter a name') }) }), async (req, res) => {
  const holiday = await inTransaction(async () => {
    const { date } = req.valid.body;
    if (await Holiday.exists({ date })) throw fieldProblem('date', 'This date is already a holiday');
    await assertNotPaid(date);
    const [created] = await Holiday.create([req.valid.body]);
    await audit('added', created);
    await recount(req, created, 'added to');
    return created;
  });
  res.status(201).json({ holiday: present(holiday) });
});

router.delete('/:id', can('hr.manage'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const holiday = await Holiday.findById(req.valid.params.id);
    if (!holiday) throw notFound('Holiday');
    await assertNotPaid(holiday.date);
    await Holiday.deleteOne({ _id: holiday._id });
    await audit('removed', holiday);
    await recount(req, holiday, 'removed from');
  });
  res.status(204).end();
});

export default router;
