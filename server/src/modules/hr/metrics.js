import { Attendance, AttendanceCorrection, Candidate, Employee, Leave, Payroll } from '../../models/index.js';
import { ENDED_STAGES } from '../../models/recruitment.js';
import { managesHr, myEmployee, reviewScope, today } from './access.js';
import { workCalendar } from './calendar.js';
import { overlapping } from './days.js';
import { countVacancies } from './jobs.js';

/** Headcount and attendance for HR, and the number of requests waiting for the caller. */
export async function peopleMetrics(req) {
  const { permissions, organization } = req.auth;
  const figures = {};
  if (managesHr(req)) {
    const date = today(req);
    const ids = await Employee.distinct('_id', { status: 'active' });
    const active = { employeeId: { $in: ids } };
    const working = (await workCalendar(organization.settings, date, date)).isWorking(date);
    figures.headcount = ids.length;
    figures.presentToday = await Attendance.countDocuments({ ...active, date });
    figures.onLeaveToday = working
      ? (await Leave.distinct('employeeId', { ...active, status: 'approved', halfDay: false, ...overlapping(date, date) })).length
      : 0;
  }
  if (permissions.includes('hr.recruit')) {
    figures.vacancies = await countVacancies();
    figures.candidates = await Candidate.countDocuments({ stage: { $nin: ENDED_STAGES } });
  }
  if (permissions.includes('hr.payroll.approve')) {
    figures.payrollToApprove = await Payroll.countDocuments({ status: 'submitted' });
  }
  const scope = await reviewScope(req);
  if (scope) {
    const me = await myEmployee(req);
    const waiting = { $and: [scope, { status: 'pending' }, me ? { employeeId: { $ne: me._id } } : {}] };
    figures.leaveToDecide = await Leave.countDocuments(waiting);
    figures.correctionsToDecide = await AttendanceCorrection.countDocuments(waiting);
  }
  return figures;
}
