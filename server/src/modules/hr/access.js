import { conflict, notFound } from '../../core/errors.js';
import { todayIn } from '../../core/money.js';
import { lock, membersWith, person } from '../../core/records.js';
import { Employee } from '../../models/index.js';

export const today = (req) => todayIn(req.auth.organization.settings.timezone);
export const managesHr = (req) => req.auth.permissions.includes('hr.manage');
export const myEmployee = (req) => Employee.findOne({ userId: req.auth.user._id });

/** Locks the caller's own employee record, so their attendance and leave change one at a time. */
export async function lockSelf(req) {
  const me = await myEmployee(req);
  if (!me) throw conflict('NO_EMPLOYEE_RECORD', 'HR has not added your employee record yet.');
  await lock(Employee, me._id, 'Employee');
  const current = await Employee.findById(me._id);
  if (current.status !== 'active') throw conflict('EMPLOYEE_LEFT', 'Your employment has ended, so this cannot change.');
  return current;
}

/** Whose requests and attendance the caller reviews: everyone, their direct reports, or nobody (null). */
export async function reviewScope(req) {
  if (managesHr(req)) return {};
  const me = await myEmployee(req);
  if (me?.status !== 'active') return null;
  const reports = await Employee.distinct('_id', { managerId: me._id });
  return reports.length ? { employeeId: { $in: reports } } : null;
}

/** Finds a request the caller reviews and locks its employee. Out of reach is the same as missing. */
export async function lockForReview(Model, req, id, label) {
  const scope = await reviewScope(req);
  const reachable = scope && (await Model.findOne({ $and: [{ _id: id }, scope] }));
  if (!reachable) throw notFound(label);
  await lock(Employee, reachable.employeeId, 'Employee');
  const employee = await Employee.findById(reachable.employeeId);
  return { request: await Model.findById(id), employee };
}

/** The reporting manager's account, when they are still able to decide. */
async function managerOf(employee) {
  const manager = employee.managerId && (await Employee.findOne({ _id: employee.managerId, status: 'active', userId: { $ne: null } }));
  if (!manager) return [];
  return (await membersWith('hr.self', { userId: manager.userId })).map((m) => m.userId._id);
}
const hrUsers = async () => (await membersWith('hr.manage')).map((m) => m.userId._id);

/** Who to tell about a new request: the reporting manager, or HR when there is none. */
export async function decidersToNotify(employee) {
  const manager = await managerOf(employee);
  return manager.length ? manager : hrUsers();
}

/** Nobody decides their own request, unless the company has no one else who could. */
export async function mayDecide(req, employee) {
  const me = req.auth.user._id;
  if (!me.equals(employee.userId)) return true;
  if (!managesHr(req)) return false;
  const others = [...(await managerOf(employee)), ...(await hrUsers())].filter((id) => !id.equals(me));
  return others.length === 0;
}

/** Pending requests the caller can decide, or null when they decide none. */
export async function toDecideFilter(req) {
  const { permissions } = req.auth;
  const scope = (permissions.includes('hr.self') || managesHr(req)) && (await reviewScope(req));
  if (!scope) return null;
  const me = await myEmployee(req);
  const others = me && !(await mayDecide(req, me)) ? { employeeId: { $ne: me._id } } : {};
  return { $and: [scope, others, { status: 'pending' }] };
}

export const employeeRef = { path: 'employeeId', select: 'name code userId managerId' };
export const requestRefs = [employeeRef, { path: 'decidedById', select: 'name' }];

/** Presents requests with whether the caller can decide each. Call only with rows in their reach. */
export async function presentRequests(req, rows, present) {
  const reviews = (await reviewScope(req)) !== null;
  const own = (row) => req.auth.user._id.equals(row.employeeId.userId);
  const mine = rows.find(own);
  const ownDecidable = Boolean(mine && reviews && (await mayDecide(req, mine.employeeId)));
  return rows.map((row) => ({
    ...present(row),
    id: row.id,
    employee: person(row.employeeId),
    status: row.status,
    reason: row.reason,
    note: row.note,
    decidedBy: person(row.decidedById),
    isMine: own(row),
    canDecide: own(row) ? ownDecidable : reviews,
  }));
}
export async function presentRequest(req, row, present) {
  await row.populate(requestRefs);
  return (await presentRequests(req, [row], present))[0];
}
