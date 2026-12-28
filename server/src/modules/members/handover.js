import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, notFound } from '../../core/errors.js';
import { permissionsOf } from '../../core/permissions.js';
import { notify } from '../../core/records.js';
import { Activity, Customer, Deal, Employee, Interview, Lead, Membership, Project, Task, Ticket } from '../../models/index.js';

/** Unfinished work that belongs to one person, and what the next one needs to be able to do it. */
const KINDS = [
  { key: 'leads', Model: Lead, field: 'ownerId', open: { status: { $ne: 'converted' } }, needs: ['crm.write'] },
  { key: 'deals', Model: Deal, field: 'ownerId', open: { stage: { $nin: ['won', 'lost'] } }, needs: ['crm.write'] },
  { key: 'customers', Model: Customer, field: 'ownerId', open: {}, needs: ['crm.write'] },
  { key: 'activities', Model: Activity, field: 'assigneeId', open: { completedAt: null }, needs: ['crm.write'] },
  { key: 'tickets', Model: Ticket, field: 'assigneeId', open: { status: { $ne: 'resolved' } }, needs: ['crm.write'] },
  { key: 'projects', Model: Project, field: 'managerId', open: { status: { $nin: ['completed', 'cancelled'] } }, needs: ['erp.projects'] },
  { key: 'tasks', Model: Task, field: 'assigneeId', open: { status: { $ne: 'done' } }, needs: ['erp.tasks', 'erp.projects'] },
  { key: 'interviews', Model: Interview, field: 'interviewerId', open: { status: 'scheduled' }, needs: ['hr.self', 'hr.recruit'] },
];

const memberById = async (id) => {
  const member = await Membership.findById(id).populate('userId', 'name').populate('roleId');
  if (!member) throw notFound('Member');
  return member;
};

/** How much unfinished work a member holds. */
export async function countWork(id) {
  const { userId } = await memberById(id);
  const counts = await Promise.all(KINDS.map(({ Model, field, open }) => Model.countDocuments({ ...open, [field]: userId._id })));
  const employee = await Employee.findOne({ userId: userId._id });
  const reports = employee ? await Employee.countDocuments({ managerId: employee._id, status: 'active' }) : 0;
  return { work: { ...Object.fromEntries(KINDS.map(({ key }, i) => [key, counts[i]])), reports } };
}

/** Moves all of it to someone else, or none of it. Finished work keeps the name of who did it. */
export async function handOver(req, id, toMemberId) {
  return inTransaction(async () => {
    const from = await memberById(id);
    const to = await memberById(toMemberId);
    if (from._id.equals(to._id) || to.status !== 'active') throw badRequest('INVALID_RECIPIENT', 'Choose another active member.');
    const held = permissionsOf(to.roleId);

    const moved = {};
    for (const { key, Model, field, open, needs } of KINDS) {
      const filter = { ...open, [field]: from.userId._id };
      const count = await Model.countDocuments(filter);
      if (!count) continue;
      if (!needs.some((p) => held.includes(p))) {
        throw badRequest('CANNOT_TAKE_OVER', `${to.userId.name}'s role cannot work with ${key}. Choose someone else, or change their role first.`);
      }
      await Model.updateMany(filter, { [field]: to.userId._id });
      moved[key] = count;
    }
    const [leaver, successor] = [await Employee.findOne({ userId: from.userId._id }), await Employee.findOne({ userId: to.userId._id, status: 'active' })];
    if (leaver && successor) {
      // The successor cannot report to themselves, or to someone below them. They move up to the leaver's own manager.
      if (successor.managerId?.equals(leaver._id)) await Employee.updateOne({ _id: successor._id }, { managerId: leaver.managerId });
      const reports = { managerId: leaver._id, status: 'active', _id: { $ne: successor._id } };
      const count = (await isBelow(successor, leaver)) ? 0 : await Employee.countDocuments(reports);
      if (count) {
        await Employee.updateMany(reports, { managerId: successor._id });
        moved.reports = count;
      }
    }
    await recordAudit('member.work_handed_over', {
      targetType: 'Membership',
      targetId: from._id,
      metadata: { name: from.userId.name, from: from.userId.name, to: to.userId.name, moved },
    });
    if (Object.keys(moved).length) {
      const list = Object.entries(moved).map(([key, n]) => `${n} ${key}`).join(', ');
      await notify(req, [to.userId._id], 'work.handed_over', `${from.userId.name}'s work is now yours: ${list}.`, '/app');
    }
    return { moved };
  });
}

/** True when `employee` still sits somewhere under `manager`, where a move would create a circle. */
async function isBelow(employee, manager) {
  let current = await Employee.findById(employee._id);
  for (let depth = 0; current?.managerId && depth < 50; depth += 1) {
    if (current.managerId.equals(manager._id)) return true;
    current = await Employee.findById(current.managerId);
  }
  return false;
}
