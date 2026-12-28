import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, forbidden, notFound } from '../../core/errors.js';
import { ALL_PERMISSIONS, covers, PERMISSIONS, permissionsOf } from '../../core/permissions.js';
import { idParams } from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Invitation, Membership, Role } from '../../models/index.js';

const body = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(60),
  description: z.string().trim().max(200).default(''),
  permissions: z.array(z.enum(ALL_PERMISSIONS)).transform((p) => [...new Set(p)]),
});

const present = (role, memberCount) => ({
  id: role.id,
  name: role.name,
  description: role.description,
  isSystem: Boolean(role.systemKey),
  permissions: permissionsOf(role),
  memberCount,
});

/** Loads a role the caller may change: custom, and no more powerful than the caller. */
async function editableRole(req) {
  const role = await Role.findById(req.valid.params.id);
  if (!role) throw notFound('Role');
  if (role.systemKey) throw forbidden('SYSTEM_ROLE', 'Built-in roles cannot be changed. Create a custom role instead.');
  assertCanGrant(req, permissionsOf(role));
  return role;
}

function assertCanGrant(req, permissions) {
  if (!covers(req.auth.permissions, permissions)) {
    throw forbidden('PRIVILEGE_ESCALATION', 'You cannot grant or change access that you do not have yourself.');
  }
}

const router = Router();

router.get('/', can('roles.read'), async (_req, res) => {
  const [roles, counts] = await Promise.all([
    Role.find().sort('createdAt _id'),
    Membership.aggregate([{ $group: { _id: '$roleId', count: { $sum: 1 } } }]),
  ]);
  const countOf = new Map(counts.map((c) => [String(c._id), c.count]));
  res.json({
    items: roles.map((r) => present(r, countOf.get(r.id) ?? 0)),
    catalog: Object.entries(PERMISSIONS).map(([key, value]) => ({ key, ...value })),
  });
});

router.post('/', can('roles.manage'), validate({ body }), async (req, res) => {
  assertCanGrant(req, req.valid.body.permissions);
  const role = await inTransaction(async () => {
    const [created] = await Role.create([req.valid.body]);
    await recordAudit('role.created', { targetType: 'Role', targetId: created._id, metadata: req.valid.body });
    return created;
  });
  res.status(201).json({ role: present(role, 0) });
});

router.put('/:id', can('roles.manage'), validate({ params: idParams, body }), async (req, res) => {
  assertCanGrant(req, req.valid.body.permissions);
  const role = await editableRole(req);
  const before = { name: role.name, permissions: permissionsOf(role) };
  await inTransaction(async () => {
    role.set(req.valid.body);
    await role.save();
    await recordAudit('role.updated', {
      targetType: 'Role',
      targetId: role._id,
      metadata: { before, after: { name: role.name, permissions: role.permissions.slice() } },
    });
  });
  res.json({ role: present(role, await Membership.countDocuments({ roleId: role._id })) });
});

router.delete('/:id', can('roles.manage'), validate({ params: idParams }), async (req, res) => {
  const role = await editableRole(req);
  await inTransaction(async () => {
    const inUse =
      (await Membership.exists({ roleId: role._id })) ||
      (await Invitation.exists({ roleId: role._id, status: 'pending' }));
    if (inUse) throw conflict('ROLE_IN_USE', 'Move its members and pending invitations to another role first.');
    await Role.deleteOne({ _id: role._id });
    await recordAudit('role.deleted', { targetType: 'Role', targetId: role._id, metadata: { name: role.name } });
  });
  res.status(204).end();
});

export default router;
