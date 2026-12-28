import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { covers, ORG_ADMIN, permissionsOf } from '../../core/permissions.js';
import { idParams, objectId } from '../../core/schemas.js';
import { belongsToTenant } from '../../core/tenant-plugin.js';
import { can, validate } from '../../middleware/index.js';
import { countWork, handOver } from './handover.js';
import { Department, Employee, Membership, Notification, Organization, Role } from '../../models/index.js';

const details = [
  { path: 'userId', select: 'name email' },
  { path: 'roleId' },
  { path: 'departmentId', select: 'name' },
];

const present = (m) => ({
  id: m.id,
  userId: m.userId.id,
  name: m.userId.name,
  email: m.userId.email,
  status: m.status,
  role: m.roleId && { id: m.roleId.id, name: m.roleId.name },
  department: m.departmentId && { id: m.departmentId.id, name: m.departmentId.name },
  joinedAt: m.createdAt,
});

const updateSchema = z
  .object({
    roleId: objectId.optional(),
    departmentId: objectId.nullable().optional(),
    status: z.enum(['active', 'inactive']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

const router = Router();

router.get('/', can('members.read'), async (_req, res) => {
  const members = await Membership.find().populate(details).sort('createdAt _id');
  res.json({ items: members.map(present) });
});

router.patch(
  '/:id',
  can('members.manage'),
  validate({ params: idParams, body: updateSchema }),
  async (req, res) => {
    const { auth } = req;
    const changes = req.valid.body;

    const updated = await inTransaction(async () => {
      const member = await Membership.findById(req.valid.params.id).populate('roleId');
      if (!member) throw notFound('Member');
      const changesAccess = changes.roleId !== undefined || changes.status !== undefined;

      if (changesAccess && member._id.equals(auth.membership._id)) {
        throw forbidden('SELF_CHANGE', 'Ask another administrator to change your own role or status.');
      }
      if (!covers(auth.permissions, permissionsOf(member.roleId))) {
        throw forbidden('PRIVILEGE_ESCALATION', 'This member has more access than you do.');
      }

      const before = { role: member.roleId?.name, status: member.status, departmentId: member.departmentId };
      const wasAdmin = member.roleId?.systemKey === ORG_ADMIN && member.status === 'active';
      let role = member.roleId;

      if (changes.roleId) {
        role = await Role.findById(changes.roleId);
        if (!role) throw badRequest('INVALID_ROLE', 'Choose a role from this workspace.');
        if (!covers(auth.permissions, permissionsOf(role))) {
          throw forbidden('PRIVILEGE_ESCALATION', 'You cannot assign a role with more access than your own.');
        }
        member.roleId = role._id;
      }
      if (changes.departmentId && !(await belongsToTenant(Department, changes.departmentId))) {
        throw badRequest('INVALID_DEPARTMENT', 'Choose a department from this workspace.');
      }
      if (changes.departmentId !== undefined) member.departmentId = changes.departmentId;
      if (changes.status) member.status = changes.status;
      await member.save();
      if (changes.departmentId !== undefined) {
        await Employee.updateOne({ userId: member.userId }, { departmentId: changes.departmentId });
      }

      const isAdmin = role?.systemKey === ORG_ADMIN && member.status === 'active';
      if (wasAdmin && !isAdmin) {
        // Two admins demoting each other would both pass the count below. Writing the same
        // organization document makes one transaction retry and see the other's change.
        await Organization.updateOne({ _id: auth.organization._id }, { $inc: { adminRevision: 1 } });
        const adminRole = await Role.findOne({ systemKey: ORG_ADMIN });
        if (!(await Membership.exists({ roleId: adminRole._id, status: 'active' }))) {
          throw conflict('LAST_ADMIN', 'A workspace needs at least one active administrator.');
        }
      }

      await recordAudit('member.updated', {
        targetType: 'Membership',
        targetId: member._id,
        metadata: {
          before,
          after: { role: role?.name, status: member.status, departmentId: member.departmentId },
        },
      });
      if (changes.roleId && before.role !== role.name) {
        await Notification.create([
          { userId: member.userId, type: 'role.changed', message: `Your role is now ${role.name}.` },
        ]);
      }
      return member;
    });

    await updated.populate(details);
    res.json({ member: present(updated) });
  },
);

router.get('/:id/work', can('members.manage'), validate({ params: idParams }), async (req, res) => {
  res.json(await countWork(req.valid.params.id));
});

router.post('/:id/handover', can('members.manage'), validate({ params: idParams, body: z.object({ toMemberId: objectId }) }), async (req, res) => {
  res.json(await handOver(req, req.valid.params.id, req.valid.body.toMemberId));
});

export default router;
