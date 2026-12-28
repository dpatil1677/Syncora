import { recordAudit } from '../../core/audit.js';
import { badRequest, conflict, forbidden } from '../../core/errors.js';
import { sendInvitation } from '../../core/mailer.js';
import { covers, permissionsOf } from '../../core/permissions.js';
import { belongsToTenant } from '../../core/tenant-plugin.js';
import { hashToken, randomToken } from '../../core/tokens.js';
import { Department, Invitation, Membership, Role, User } from '../../models/index.js';

const TTL = 7 * 24 * 3_600_000;
export const expiry = () => new Date(Date.now() + TTL);

/**
 * Creates an invitation on behalf of the caller, who needs members.invite. Run it in a
 * transaction, then call deliver() once that has been committed.
 */
export async function createInvitation(req, { email, roleId, departmentId }) {
  const { user, organization, permissions } = req.auth;
  if (!permissions.includes('members.invite')) throw forbidden('FORBIDDEN', 'You cannot invite members.');
  const role = await Role.findById(roleId);
  if (!role) throw badRequest('INVALID_ROLE', 'Choose a role from this workspace.');
  if (!covers(permissions, permissionsOf(role))) {
    throw forbidden('PRIVILEGE_ESCALATION', 'You cannot invite someone with more access than your own.');
  }
  if (departmentId && !(await belongsToTenant(Department, departmentId))) {
    throw badRequest('INVALID_DEPARTMENT', 'Choose a department from this workspace.');
  }
  const account = await User.findOne({ email });
  const member = account && (await Membership.findOne({ userId: account._id }));
  if (member) {
    throw conflict(
      'ALREADY_MEMBER',
      member.status === 'active' ? 'This person is already a member.' : 'This person is an inactive member. Reactivate them instead.',
    );
  }
  if (await Invitation.exists({ email, status: 'pending' })) {
    throw conflict('ALREADY_INVITED', 'This person already has an invitation. Resend it instead.');
  }
  const token = randomToken();
  const [invitation] = await Invitation.create([
    { email, roleId, departmentId, invitedBy: user._id, tokenHash: hashToken(token), expiresAt: expiry() },
  ]);
  await recordAudit('invitation.created', {
    targetType: 'Invitation',
    targetId: invitation._id,
    metadata: { email, role: role.name },
  });
  const deliver = () => sendInvitation({ email, organizationName: organization.name, inviterName: user.name, token });
  return { invitation, deliver };
}
