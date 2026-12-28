import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Attendance, Employee, Leave } from '../../models/index.js';
import { lockSelf, myEmployee, reviewScope, today } from './access.js';
import { workCalendar } from './calendar.js';
import { datesBetween, describeDay, monthBounds, overlapping } from './days.js';

/** A longer shift means a forgotten check-out, which needs a correction. */
export const MAX_SHIFT = 16 * 3_600_000;

/** The shift someone is on now, which may have started yesterday evening. */
export const openShift = (employeeId) =>
  Attendance.findOne({ employeeId, checkOut: null, checkIn: { $gte: new Date(Date.now() - MAX_SHIFT) } }).sort('-date');

/** Approved leave for the whole of any day in a period. */
export const fullDayLeave = (employeeId, from, to) =>
  Leave.findOne({ employeeId, status: 'approved', halfDay: false, ...overlapping(from, to) });

const present = (r) => ({ date: r.date, checkIn: r.checkIn, checkOut: r.checkOut });

const router = Router();

router.post('/check-in', can('hr.self'), async (req, res) => {
  const record = await inTransaction(async () => {
    const me = await lockSelf(req);
    const date = today(req);
    if (me.joinedOn > date) throw conflict('NOT_STARTED', 'Your employment has not started yet.');
    if (await openShift(me._id)) throw conflict('ALREADY_CHECKED_IN', 'You are already checked in.');
    if (await Attendance.exists({ employeeId: me._id, date })) {
      throw conflict('DAY_RECORDED', 'Today already has an attendance record. Request a correction if a time is wrong.');
    }
    if (await fullDayLeave(me._id, date, date)) throw conflict('ON_LEAVE', 'You are on approved leave today.');
    const [created] = await Attendance.create([{ employeeId: me._id, date, checkIn: new Date() }]);
    return created;
  });
  res.status(201).json({ record: present(record) });
});

router.post('/check-out', can('hr.self'), async (req, res) => {
  const record = await inTransaction(async () => {
    const me = await lockSelf(req);
    const open = await openShift(me._id);
    if (!open) throw conflict('NOT_CHECKED_IN', 'You are not checked in. Request a correction if you forgot to check in or out.');
    open.checkOut = new Date();
    await open.save();
    return open;
  });
  res.json({ record: present(record) });
});

/** One employee's month up to today: the caller's own, or that of someone they review. */
router.get(
  '/month',
  can('hr.self', 'hr.manage'),
  validate({ query: z.object({ month: s.month, employeeId: s.objectId.optional() }) }),
  async (req, res) => {
    const { month, employeeId } = req.valid.query;
    const mine = await myEmployee(req);
    let employee = mine;
    if (employeeId && !mine?._id.equals(employeeId)) {
      const scope = await reviewScope(req);
      const reachable = scope && (!scope.employeeId || scope.employeeId.$in.some((id) => id.equals(employeeId)));
      employee = reachable ? await Employee.findById(employeeId) : null;
    }
    if (!employee) throw notFound('Employee');

    const [first, last] = monthBounds(month);
    const from = [first, employee.joinedOn].sort().at(-1);
    const to = [last, today(req), employee.leftOn].filter(Boolean).sort()[0];
    const [records, leaves] = await Promise.all([
      Attendance.find({ employeeId: employee._id, date: { $gte: first, $lte: last } }),
      Leave.find({ employeeId: employee._id, status: 'approved', ...overlapping(first, last) }),
    ]);
    const calendar = await workCalendar(req.auth.organization.settings, first, last);
    const days = datesBetween(from, to).map((date) =>
      describeDay({
        date,
        calendar,
        record: records.find((r) => r.date === date),
        leave: leaves.find((l) => l.from <= date && l.to >= date),
      }),
    );
    res.json({
      month,
      days: days.reverse(),
      present: days.filter((d) => d.state === 'present').length,
      minutes: days.reduce((sum, d) => sum + (d.minutes ?? 0), 0),
    });
  },
);

/** Everyone the caller reviews, on one day. */
router.get(
  '/day',
  can('hr.self', 'hr.manage'),
  validate({ query: s.pageQuery.extend({ date: s.calendarDate }) }),
  async (req, res) => {
    const { page, limit, date } = req.valid.query;
    const scope = await reviewScope(req);
    if (!scope || date > today(req)) return res.json({ page, limit, total: 0, items: [] });
    const filter = {
      $and: [
        scope.employeeId ? { _id: scope.employeeId } : {},
        { joinedOn: { $lte: date } },
        { $or: [{ leftOn: null }, { leftOn: { $gte: date } }] },
      ],
    };
    const [employees, total] = await Promise.all([
      Employee.find(filter).collation({ locale: 'en' }).sort('name _id').skip((page - 1) * limit).limit(limit),
      Employee.countDocuments(filter),
    ]);
    const ids = employees.map((e) => e._id);
    const [records, leaves] = await Promise.all([
      Attendance.find({ employeeId: { $in: ids }, date }),
      Leave.find({ employeeId: { $in: ids }, status: 'approved', ...overlapping(date, date) }),
    ]);
    const calendar = await workCalendar(req.auth.organization.settings, date, date);
    return res.json({
      page,
      limit,
      total,
      items: employees.map((e) => ({
        employee: { id: e.id, name: e.name, designation: e.designation },
        ...describeDay({
          date,
          calendar,
          record: records.find((r) => r.employeeId.equals(e._id)),
          leave: leaves.find((l) => l.employeeId.equals(e._id)),
        }),
      })),
    });
  },
);

export default router;
