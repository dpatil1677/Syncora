import { Router } from 'express';
import { z } from 'zod';
import { conflict } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { addDays, formatCalendarDate, formatMonth } from '../../core/money.js';
import * as s from '../../core/schemas.js';
import { membersWith } from '../../core/records.js';
import { Attendance, Leave, Notification, Payslip } from '../../models/index.js';
import { LEAVE_TYPES } from '../../models/hr.js';
import { today } from './access.js';
import { assertWithinAllowance } from './balances.js';
import { workCalendar } from './calendar.js';
import { countWorkingDays, overlapping } from './days.js';
import { addRequestRoutes, reason } from './requests.js';

const period = ({ from, to }) => (from === to ? formatCalendarDate(from) : `${formatCalendarDate(from)} to ${formatCalendarDate(to)}`);

/** Someone cannot have worked and been on leave for the whole of the same day. */
async function assertNotWorked(employeeId, { from, to, halfDay }) {
  const worked = !halfDay && (await Attendance.findOne({ employeeId, date: { $gte: from, $lte: to } }).sort('date'));
  if (worked) throw conflict('WORKED_THAT_DAY', `Attendance is already recorded on ${formatCalendarDate(worked.date)}.`);
}

async function build(req, me) {
  const { type, from, to, halfDay } = req.valid.body;
  if (to < from) throw fieldProblem('to', 'Choose a date after the first day');
  if (to > addDays(from, 365)) throw fieldProblem('to', 'Request at most one year at a time');
  if (halfDay && from !== to) throw fieldProblem('halfDay', 'A half day covers one date');
  if (from < me.joinedOn) throw fieldProblem('from', 'Choose a date after you joined');
  const { settings } = req.auth.organization;
  const worked = countWorkingDays(from, to, await workCalendar(settings, from, to));
  const days = halfDay ? worked / 2 : worked;
  if (days === 0) throw fieldProblem('from', 'There are no working days in this period');
  const other = await Leave.findOne({ employeeId: me._id, status: { $in: ['pending', 'approved'] }, ...overlapping(from, to) });
  if (other) throw conflict('OVERLAPPING_LEAVE', `You already asked for leave on ${period(other)}.`);
  await assertNotWorked(me._id, { from, to, halfDay });
  const leave = { type, from, to, halfDay, days };
  await assertWithinAllowance(settings, me, leave);
  return leave;
}

/** Approved payroll never changes, so whoever prepares it is told to settle the difference next time. */
async function flagPaidMonths(_req, leave, employee) {
  if (leave.type !== 'unpaid') return;
  const slips = await Payslip.find({ employeeId: employee._id, approved: true, period: { $gte: leave.from.slice(0, 7), $lte: leave.to.slice(0, 7) } }).sort('period');
  if (!slips.length) return;
  const preparers = await membersWith('hr.salary');
  const months = slips.map((p) => formatMonth(p.period)).join(', ');
  const message = `Unpaid leave of ${employee.name} changed after payroll for ${months} was approved. Add an adjustment to the next payroll.`;
  // Also to the person who decided it, because they may be the one preparing payroll.
  await Notification.insertMany(preparers.map((m) => ({ userId: m.userId._id, type: 'payroll.difference', message, link: '/app/hr/payroll' })));
}

const router = Router();
addRequestRoutes(router, {
  Model: Leave,
  label: 'Leave request',
  key: 'leave',
  link: '/app/hr/leave',
  sort: '-from -_id',
  body: z.object({ type: z.enum(LEAVE_TYPES), from: s.calendarDate, to: s.calendarDate, halfDay: z.boolean().default(false), reason }),
  present: (l) => ({ type: l.type, from: l.from, to: l.to, halfDay: l.halfDay, days: l.days }),
  describe: (l) => ({ from: l.from, to: l.to }),
  summary: (l) => `leave on ${period(l)}`,
  asks: (l) => `asked for leave on ${period(l)}`,
  build,
  apply: async (req, leave, employee) => {
    await assertNotWorked(employee._id, leave);
    // The allowance may have been lowered since the request.
    await assertWithinAllowance(req.auth.organization.settings, employee, leave, { approving: true });
  },
  changed: flagPaidMonths,
  allowWithdrawal: true,
  // Leave that has begun is part of the record, so a manager has to withdraw it.
  canCancel: (req, l) => l.status === 'pending' || (l.status === 'approved' && l.from > today(req)),
});
export default router;
