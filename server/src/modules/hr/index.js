import { Router } from 'express';
import { z } from 'zod';
import { addDays } from '../../core/money.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Attendance } from '../../models/index.js';
import { myEmployee, reviewScope, today } from './access.js';
import attendance, { fullDayLeave, openShift } from './attendance.js';
import { approvedLeave } from './availability.js';
import balances from './balances.js';
import { workCalendar } from './calendar.js';
import candidates from './candidates.js';
import corrections from './corrections.js';
import employees, { presentEmployee, withRefs } from './employees.js';
import holidays from './holidays.js';
import interviews from './interviews.js';
import jobs from './jobs.js';
import leaves from './leaves.js';
import policy from './leave-policy.js';
import offerRoutes from './offers.js';
import payroll from './payroll.js';
import payslips from './payslips.js';
import salaries from './salaries.js';

export default function hrRoutes(limiters) {
  const router = Router();

  /** The caller's own record and today's state, for their profile and attendance pages. */
  router.get('/me', can('hr.self', 'hr.manage'), async (req, res) => {
    const canReview = (await reviewScope(req)) !== null;
    const me = await myEmployee(req);
    if (!me) return res.json({ employee: null, canReview });
    await withRefs(me);
    const date = today(req);
    const record = (await openShift(me._id)) ?? (await Attendance.findOne({ employeeId: me._id, date }));
    const calendar = await workCalendar(req.auth.organization.settings, date, date);
    return res.json({
      employee: presentEmployee(me),
      canReview,
      today: {
        date,
        checkIn: record?.checkIn ?? null,
        checkOut: record?.checkOut ?? null,
        holiday: calendar.holidays.get(date) ?? null,
        onLeave: Boolean(await fullDayLeave(me._id, date, date)),
      },
    });
  });

  /** Who is away. Colleagues see names and dates, not the type of leave or the reason. */
  router.get(
    '/availability',
    can('hr.self', 'hr.manage'),
    validate({
      query: z
        .object({ from: s.calendarDate, to: s.calendarDate })
        .refine((v) => v.from <= v.to && v.to <= addDays(v.from, 62), { path: ['to'], message: 'Choose a period of up to two months' }),
    }),
    async (req, res) => {
      const { from, to } = req.valid.query;
      const rows = await approvedLeave(from, to);
      const { holidays } = await workCalendar(req.auth.organization.settings, from, to);
      res.json({ holidays: Object.fromEntries(holidays), items: rows.map((l) => ({ id: l.id, name: l.employeeId.name, from: l.from, to: l.to, halfDay: l.halfDay })) });
    },
  );

  router.use('/employees', employees);
  router.use('/attendance', attendance);
  router.use('/corrections', corrections);
  router.use('/leaves', leaves);
  router.use('/balances', balances);
  router.use('/holidays', holidays);
  router.use('/leave-policy', policy);
  router.use('/salaries', salaries);
  router.use('/payroll', payroll);
  router.use('/payslips', payslips);
  router.use('/jobs', jobs);
  router.use('/candidates', candidates);
  router.use('/interviews', interviews);
  router.use('/offers', offerRoutes(limiters));
  return router;
}
