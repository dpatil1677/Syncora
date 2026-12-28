import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, notFound } from '../../core/errors.js';
import { idParams, objectId } from '../../core/schemas.js';
import { belongsToTenant } from '../../core/tenant-plugin.js';
import { can, validate } from '../../middleware/index.js';
import { Department, Employee, Invitation, Job, Membership, Offer } from '../../models/index.js';

const body = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(80),
  managerId: objectId.nullable().default(null),
});

const manager = { path: 'managerId', select: 'userId', populate: { path: 'userId', select: 'name' } };
const present = (d, memberCount) => ({
  id: d.id,
  name: d.name,
  manager: d.managerId && { id: d.managerId.id, name: d.managerId.userId.name },
  memberCount,
});

async function assertManager(id) {
  if (id && !(await belongsToTenant(Membership, id))) {
    throw badRequest('INVALID_MANAGER', 'Choose a manager from this workspace.');
  }
}

const router = Router();

router.get('/', can('departments.read'), async (_req, res) => {
  const [departments, counts] = await Promise.all([
    Department.find().populate(manager).sort('name'),
    Membership.aggregate([{ $match: { status: 'active' } }, { $group: { _id: '$departmentId', count: { $sum: 1 } } }]),
  ]);
  const countOf = new Map(counts.map((c) => [String(c._id), c.count]));
  res.json({ items: departments.map((d) => present(d, countOf.get(d.id) ?? 0)) });
});

router.post('/', can('departments.manage'), validate({ body }), async (req, res) => {
  await assertManager(req.valid.body.managerId);
  const department = await inTransaction(async () => {
    const [created] = await Department.create([req.valid.body]);
    await recordAudit('department.created', {
      targetType: 'Department',
      targetId: created._id,
      metadata: { name: created.name },
    });
    return created;
  });
  await department.populate(manager);
  res.status(201).json({ department: present(department, 0) });
});

router.put('/:id', can('departments.manage'), validate({ params: idParams, body }), async (req, res) => {
  const department = await Department.findById(req.valid.params.id);
  if (!department) throw notFound('Department');
  await assertManager(req.valid.body.managerId);
  await inTransaction(async () => {
    department.set(req.valid.body);
    await department.save();
    await recordAudit('department.updated', {
      targetType: 'Department',
      targetId: department._id,
      metadata: { name: department.name },
    });
  });
  await department.populate(manager);
  const members = await Membership.countDocuments({ departmentId: department._id, status: 'active' });
  res.json({ department: present(department, members) });
});

router.delete('/:id', can('departments.manage'), validate({ params: idParams }), async (req, res) => {
  const { id } = req.valid.params;
  await inTransaction(async () => {
    const department = await Department.findOneAndDelete({ _id: id });
    if (!department) throw notFound('Department');
    await Membership.updateMany({ departmentId: id }, { departmentId: null });
    await Invitation.updateMany({ departmentId: id }, { departmentId: null });
    await Employee.updateMany({ departmentId: id }, { departmentId: null });
    await Job.updateMany({ departmentId: id }, { departmentId: null });
    await Offer.updateMany({ departmentId: id }, { departmentId: null });
    await recordAudit('department.deleted', {
      targetType: 'Department',
      targetId: department._id,
      metadata: { name: department.name },
    });
  });
  res.status(204).end();
});

export default router;
