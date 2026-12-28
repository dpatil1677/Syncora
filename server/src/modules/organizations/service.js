import { randomBytes } from 'node:crypto';
import { recordAudit } from '../../core/audit.js';
import { runInTenant, runUnscoped } from '../../core/context.js';
import { ORG_ADMIN, SYSTEM_ROLES } from '../../core/permissions.js';
import { Membership, Organization, Role } from '../../models/index.js';

const slugify = (name) => {
  const base = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${base || 'workspace'}-${randomBytes(3).toString('hex')}`;
};

/** Creates a workspace with the built-in roles and its first administrator. Call inside a transaction. */
export async function createOrganization({ name, userId, status }) {
  const [organization] = await Organization.create([{ name, slug: slugify(name), status, createdBy: userId }]);
  await runInTenant(
    organization._id,
    async () => {
      const roles = await Role.insertMany(
        Object.entries(SYSTEM_ROLES).map(([systemKey, { name, description }]) => ({ systemKey, name, description })),
      );
      const admin = roles.find((r) => r.systemKey === ORG_ADMIN);
      await Membership.create([{ userId, roleId: admin._id }]);
      await recordAudit('organization.created', {
        targetType: 'Organization',
        targetId: organization._id,
        metadata: { name },
      });
    },
    { actorId: userId },
  );
  return organization;
}

/** Workspaces the user can open. Suspended ones are listed so the user can see why access stopped. */
export async function listWorkspaces(userId) {
  const memberships = await runUnscoped(() =>
    Membership.find({ userId, status: 'active' }).populate('organizationId').populate('roleId').sort('createdAt'),
  );
  return memberships
    .filter((m) => m.organizationId && m.organizationId.status !== 'pending')
    .map((m) => ({
      id: m.organizationId.id,
      name: m.organizationId.name,
      status: m.organizationId.status,
      role: m.roleId?.name,
    }));
}

export const presentOrganization = (o) => ({
  id: o.id,
  name: o.name,
  slug: o.slug,
  status: o.status,
  contact: {
    email: o.contact?.email ?? '',
    phone: o.contact?.phone ?? '',
    address: o.contact?.address ?? '',
    website: o.contact?.website ?? '',
  },
  logoUrl: o.logoUrl ?? '',
  settings: { timezone: o.settings.timezone, currency: o.settings.currency, workingDays: [...o.settings.workingDays], requireTwoStep: o.settings.requireTwoStep },
});
