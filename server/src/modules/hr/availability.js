import { addDays } from '../../core/money.js';
import { Employee, Leave } from '../../models/index.js';
import { today } from './access.js';
import { overlapping } from './days.js';

/** Approved leave in a period, with the employee loaded. People who left are not included. */
export async function approvedLeave(from, to, filter = {}) {
  const leaves = await Leave.find({ ...filter, status: 'approved', ...overlapping(from, to) })
    .sort('from _id')
    .populate('employeeId', 'name status userId');
  return leaves.filter((l) => l.employeeId?.status === 'active');
}

/** Approved leave in the next 60 days by user ID. Only dates: the type of leave is private. */
export async function leaveByUser(req, userIds) {
  const ids = await Employee.distinct('_id', { userId: { $in: userIds } });
  const byUser = new Map();
  for (const l of await approvedLeave(today(req), addDays(today(req), 60), { employeeId: { $in: ids } })) {
    const key = String(l.employeeId.userId);
    byUser.set(key, [...(byUser.get(key) ?? []), { from: l.from, to: l.to, halfDay: l.halfDay }]);
  }
  return byUser;
}
