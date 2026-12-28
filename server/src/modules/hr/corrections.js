import { Router } from 'express';
import { z } from 'zod';
import { conflict } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { addDays, formatCalendarDate, instantAt } from '../../core/money.js';
import * as s from '../../core/schemas.js';
import { Attendance, AttendanceCorrection } from '../../models/index.js';
import { today } from './access.js';
import { fullDayLeave, MAX_SHIFT } from './attendance.js';
import { addRequestRoutes, reason } from './requests.js';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time');

async function build(req, me) {
  const { date, checkIn: inTime, checkOut: outTime } = req.valid.body;
  const { timezone } = req.auth.organization.settings;
  if (date > today(req)) throw fieldProblem('date', 'Choose today or an earlier date');
  if (date < me.joinedOn) throw fieldProblem('date', 'Choose a date after you joined');
  if (!outTime && date !== today(req)) throw fieldProblem('checkOut', 'Enter the time you finished');
  const checkIn = instantAt(date, inTime, timezone);
  // An earlier clock time means the shift ended after midnight.
  const checkOut = outTime ? instantAt(outTime > inTime ? date : addDays(date, 1), outTime, timezone) : null;
  if (checkIn > new Date()) throw fieldProblem('checkIn', 'This time has not come yet');
  if (checkOut > new Date()) throw fieldProblem('checkOut', 'This time has not come yet');
  if (checkOut && checkOut - checkIn > MAX_SHIFT) throw fieldProblem('checkOut', 'A day can be at most 16 hours long');
  if (await AttendanceCorrection.exists({ employeeId: me._id, date, status: 'pending' })) {
    throw conflict('ALREADY_REQUESTED', 'You already asked to correct this day. Cancel that request first.');
  }
  if (await fullDayLeave(me._id, date, date)) throw conflict('ON_LEAVE', 'You were on approved leave that day.');
  return { date, checkIn, checkOut };
}

async function apply(_req, request, employee) {
  const { date, checkIn } = request;
  if (await fullDayLeave(employee._id, date, date)) throw conflict('ON_LEAVE', 'This person is on approved leave that day.');
  const record = (await Attendance.findOne({ employeeId: employee._id, date })) ?? new Attendance({ employeeId: employee._id, date });
  // They may have checked out after asking, so an empty time does not erase a recorded one.
  const checkOut = request.checkOut ?? record.checkOut;
  if (checkOut && checkOut <= checkIn) throw conflict('INVALID_TIMES', 'The new check-in is after the recorded check-out. Reject this and ask for both times.');
  record.set({ checkIn, checkOut, corrected: true });
  await record.save();
}

const router = Router();
addRequestRoutes(router, {
  Model: AttendanceCorrection,
  label: 'Correction',
  key: 'attendance_correction',
  link: '/app/hr/attendance',
  sort: '-date -_id',
  body: z.object({ date: s.calendarDate, checkIn: time, checkOut: s.optional(time).default(''), reason }),
  present: (c) => ({ date: c.date, checkIn: c.checkIn, checkOut: c.checkOut }),
  describe: (c) => ({ date: c.date }),
  summary: (c) => `attendance on ${formatCalendarDate(c.date)}`,
  asks: (c) => `asked to correct attendance on ${formatCalendarDate(c.date)}`,
  build,
  apply,
  allowWithdrawal: false,
  canCancel: (_req, c) => c.status === 'pending',
});
export default router;
