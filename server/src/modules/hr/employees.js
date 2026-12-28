import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { exportable, sendCsv } from '../../core/csv.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { assertCurrent, lock, membersWith, nextNumber, notify, person, searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { belongsToTenant } from '../../core/tenant-plugin.js';
import { can, validate } from '../../middleware/index.js';
import { Attendance, AttendanceCorrection, Candidate, Department, Employee, Invitation, Leave, LeaveAdjustment, Membership, Payslip, Salary, User } from '../../models/index.js';
import { EMPLOYMENT_TYPES } from '../../models/hr.js';
import { createInvitation } from '../invitations/service.js';
import { today } from './access.js';

const body = z.object({
  name: s.personName,
  designation: s.text(100).min(2, 'Enter a job title'),
  departmentId: s.objectId.nullable().default(null),
  managerId: s.objectId.nullable().default(null),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('full_time'),
  joinedOn: s.calendarDate,
  phone: s.optional(s.phone).default(''),
  address: s.text(300).default(''),
  dateOfBirth: s.calendarDate.nullable().default(null),
  emergencyName: s.text(100).default(''),
  emergencyPhone: s.optional(s.phone).default(''),
});
// The role is only needed for someone who is not a member yet.
const newBody = body.extend({ email: s.email, roleId: s.objectId.optional() });
const statusBody = z.discriminatedUnion('status', [
  z.object({ status: z.literal('left'), leftOn: s.calendarDate }),
  z.object({ status: z.literal('active') }),
]);

const refs = [
  { path: 'departmentId', select: 'name' },
  { path: 'managerId', select: 'name' },
];
const summary = (e) => ({
  id: e.id,
  version: e.__v ?? 0,
  code: e.code,
  name: e.name,
  email: e.email,
  designation: e.designation,
  department: person(e.departmentId),
  manager: person(e.managerId),
  status: e.status,
  hasAccount: Boolean(e.userId),
});
export const presentEmployee = (e) => ({
  ...summary(e),
  employmentType: e.employmentType,
  joinedOn: e.joinedOn,
  leftOn: e.leftOn,
  phone: e.phone,
  address: e.address,
  dateOfBirth: e.dateOfBirth,
  emergencyName: e.emergencyName,
  emergencyPhone: e.emergencyPhone,
});
export const withRefs = (employee) => employee.populate(refs);

/** Whether the person can sign in: active, inactive, invited, expired or none. */
async function accountState(employee) {
  if (employee.userId) return (await Membership.findOne({ userId: employee.userId }))?.status ?? 'none';
  const invitation = await Invitation.findOne({ email: employee.email, status: 'pending' });
  if (!invitation) return 'none';
  return invitation.expiresAt > new Date() ? 'invited' : 'expired';
}
const detail = async (employee) => {
  await withRefs(employee);
  return { employee: { ...presentEmployee(employee), account: await accountState(employee) } };
};
const audit = (event, employee, metadata) =>
  recordAudit(event, { targetType: 'Employee', targetId: employee._id, metadata: { name: employee.name, ...metadata } });

async function checkReferences(req, values, employeeId) {
  if (values.dateOfBirth && values.dateOfBirth >= today(req)) throw fieldProblem('dateOfBirth', 'Enter a date in the past');
  if (values.departmentId && !(await belongsToTenant(Department, values.departmentId))) {
    throw badRequest('INVALID_DEPARTMENT', 'Choose a department from this workspace.');
  }
  if (!values.managerId) return;
  // Walking up from the new manager must not lead back to this employee.
  const seen = new Set();
  let next = values.managerId;
  while (next && !seen.has(String(next))) {
    if (employeeId?.equals(next)) throw fieldProblem('managerId', 'This would make them report to themselves');
    seen.add(String(next));
    const manager = await Employee.findById(next);
    if (!manager) throw badRequest('INVALID_MANAGER', 'Choose a manager from this workspace.');
    next = manager.managerId;
  }
}

async function lockEmployee(id) {
  await lock(Employee, id, 'Employee');
  return Employee.findById(id);
}

/**
 * Adds an employee. An existing member is linked, and anyone else is invited in the same step.
 * Run it in a transaction, then call deliver() once that has been committed.
 */
export async function addEmployee(req, values, roleId) {
  if (await Employee.exists({ email: values.email })) throw conflict('ALREADY_EMPLOYEE', 'This email address already has an employee record.');
  await checkReferences(req, values);
  const user = await User.findOne({ email: values.email });
  const member = user && (await Membership.findOne({ userId: user._id }));
  let deliver = () => {};
  if (member) {
    await Membership.updateOne({ _id: member._id }, { departmentId: values.departmentId });
  } else if (!(await Invitation.exists({ email: values.email, status: 'pending' }))) {
    if (!roleId) throw fieldProblem('roleId', 'Choose a role, because this person has no account yet');
    ({ deliver } = await createInvitation(req, { email: values.email, roleId, departmentId: values.departmentId }));
  }
  const code = await nextNumber(req, 'employee', 'E');
  const [employee] = await Employee.create([{ ...values, code, userId: member ? user._id : null }]);
  await audit('employee.added', employee);
  return { employee, deliver };
}

const router = Router();
router.use(can('hr.manage'));

router.get(
  '/',
  validate({
    query: s.pageQuery.extend({
      ...exportable,
      q: s.text(100).default(''),
      status: z.enum(['active', 'left']).optional(),
      departmentId: s.objectId.optional(),
    }),
  }),
  async (req, res) => {
    const { page, limit, q, status, departmentId, format } = req.valid.query;
    const filter = {
      $and: [searchFilter(q, ['name', 'code', 'email', 'designation']), status ? { status } : {}, departmentId ? { departmentId } : {}],
    };
    if (format === 'csv') {
      return sendCsv(req, res, 'employees', Employee.find(filter).collation({ locale: 'en' }).sort('name _id').populate(refs), {
        Code: (e) => e.code, Name: (e) => e.name, Email: (e) => e.email, Phone: (e) => e.phone, 'Job title': (e) => e.designation, Department: (e) => e.departmentId?.name, Manager: (e) => e.managerId?.name,
        'Employment type': (e) => e.employmentType, Joined: (e) => e.joinedOn, Status: (e) => e.status, Left: (e) => e.leftOn,
      });
    }
    const [items, total] = await Promise.all([
      Employee.find(filter).collation({ locale: 'en' }).sort('name _id').skip((page - 1) * limit).limit(limit).populate(refs),
      Employee.countDocuments(filter),
    ]);
    return res.json({ page, limit, total, items: items.map(summary) });
  },
);

router.post('/', validate({ body: newBody }), async (req, res) => {
  const { roleId, ...values } = req.valid.body;
  const { employee, deliver } = await inTransaction(() => addEmployee(req, values, roleId));
  deliver();
  res.status(201).json(await detail(employee));
});

router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  const employee = await Employee.findById(req.valid.params.id);
  if (!employee) throw notFound('Employee');
  res.json(await detail(employee));
});

router.put('/:id', validate({ params: s.idParams, body }), async (req, res) => {
  const employee = await inTransaction(async () => {
    const found = await lockEmployee(req.valid.params.id);
    await checkReferences(req, req.valid.body, found._id);
    if (found.leftOn && req.valid.body.joinedOn > found.leftOn) throw fieldProblem('joinedOn', 'Choose a date before they left');
    assertCurrent(req, found);
    found.set(req.valid.body);
    // Field names only: the audit log has more readers than employee records.
    const changed = found.modifiedPaths().filter((path) => path in req.valid.body);
    if (found.userId && found.isModified('departmentId')) {
      await Membership.updateOne({ userId: found.userId }, { departmentId: found.departmentId });
    }
    await found.save();
    if (changed.length) await audit('employee.updated', found, { changed });
    return found;
  });
  res.json(await detail(employee));
});

router.patch('/:id/status', validate({ params: s.idParams, body: statusBody }), async (req, res) => {
  const { status, leftOn = null } = req.valid.body;
  const employee = await inTransaction(async () => {
    const found = await lockEmployee(req.valid.params.id);
    if (found.status === status) return found;
    if (status === 'left') {
      if (leftOn > today(req)) throw fieldProblem('leftOn', 'Choose today or an earlier date');
      if (leftOn < found.joinedOn) throw fieldProblem('leftOn', 'Choose a date after they joined');
      const pending = { employeeId: found._id, status: 'pending' };
      if ((await Leave.exists(pending)) || (await AttendanceCorrection.exists(pending))) {
        throw conflict('PENDING_REQUESTS', 'Decide their pending leave and attendance requests first.');
      }
      if (found.userId && (await Membership.exists({ userId: found.userId, status: 'active' }))) {
        const admins = (await membersWith('members.manage')).map((m) => m.userId._id);
        await notify(req, admins, 'hr.left', `${found.name} has left. Deactivate their account to end their access.`, '/app/members');
      }
    }
    found.set({ status, leftOn });
    await found.save();
    await audit(status === 'left' ? 'employee.left' : 'employee.returned', found);
    return found;
  });
  res.json(await detail(employee));
});

/** For records added by mistake. Anyone with history is marked as left instead. */
router.delete('/:id', validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const found = await lockEmployee(req.valid.params.id);
    const own = { employeeId: found._id };
    if ((await Attendance.exists(own)) || (await Leave.exists(own)) || (await AttendanceCorrection.exists(own)) || (await Payslip.exists(own))) {
      throw conflict('EMPLOYEE_HAS_HISTORY', 'This employee has attendance, leave or payroll records. Mark them as left instead.');
    }
    if (await Employee.exists({ managerId: found._id })) {
      throw conflict('EMPLOYEE_HAS_REPORTS', 'Other employees report to this person. Give them another manager first.');
    }
    const invitation = found.userId ? null : await Invitation.findOne({ email: found.email, status: 'pending' });
    if (invitation) {
      if (!req.auth.permissions.includes('members.invite')) throw forbidden('FORBIDDEN', 'Ask someone who manages invitations to revoke theirs first.');
      await Invitation.updateOne({ _id: invitation._id }, { status: 'revoked' });
      await recordAudit('invitation.revoked', { targetType: 'Invitation', targetId: invitation._id, metadata: { email: found.email } });
    }
    await Salary.deleteMany(own);
    await LeaveAdjustment.deleteMany(own);
    // Someone hired from recruitment can be hired again.
    await Candidate.updateOne({ employeeId: found._id }, { stage: 'selected', employeeId: null });
    await Employee.deleteOne({ _id: found._id });
    await audit('employee.deleted', found);
  });
  res.status(204).end();
});

export default router;
