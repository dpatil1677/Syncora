import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { runInTenant, runUnscoped } from '../../core/context.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, forbidden, notFound, unauthorized } from '../../core/errors.js';
import { sendInvitation } from '../../core/mailer.js';
import { covers, permissionsOf } from '../../core/permissions.js';
import * as s from '../../core/schemas.js';
import { hashPassword, hashToken, randomToken, verifyPassword } from '../../core/tokens.js';
import { authenticate, can, requireTenant, validate } from '../../middleware/index.js';
import { AuthToken, Employee, Invitation, Membership, Notification, Organization, User } from '../../models/index.js';
import { respondWithSession } from '../auth/routes.js';
import { passSecondStep, revokeSessions, startSession } from '../auth/service.js';
import { createInvitation, expiry } from './service.js';

const present = (i) => ({
  id: i.id,
  email: i.email,
  role: i.roleId && { id: i.roleId.id, name: i.roleId.name },
  department: i.departmentId && { id: i.departmentId.id, name: i.departmentId.name },
  expiresAt: i.expiresAt,
  expired: i.expiresAt < new Date(),
});
const details = [
  { path: 'roleId', select: 'name' },
  { path: 'departmentId', select: 'name' },
];

async function findOpenInvitation(token) {
  const invitation = await runUnscoped(() =>
    Invitation.findOne({ tokenHash: hashToken(token), status: 'pending', expiresAt: { $gt: new Date() } }),
  );
  const organization = invitation && (await Organization.findOne({ _id: invitation.organizationId, status: 'active' }));
  if (!organization) {
    throw badRequest('TOKEN_INVALID', 'This invitation is invalid, expired or already used. Ask for a new one.');
  }
  // An unverified account proves nothing about who owns the inbox, so it counts as new.
  const account = await User.findOne({ email: invitation.email }).select('+passwordHash');
  return { invitation, organization, account, isExisting: Boolean(account?.emailVerifiedAt) };
}

export default function invitationRoutes(limiters) {
  const router = Router();

  /* ---------- Public: the invited person ---------- */

  router.post('/lookup', limiters.auth, validate({ body: z.object({ token: s.token }) }), async (req, res) => {
    const { invitation, organization, isExisting } = await findOpenInvitation(req.valid.body.token);
    res.json({ email: invitation.email, organizationName: organization.name, hasAccount: isExisting });
  });

  router.post(
    '/accept',
    limiters.auth,
    validate({ body: z.object({ token: s.token, name: s.personName.optional(), password: s.existingPassword, code: s.secondStepCode.optional() }) }),
    async (req, res) => {
      const { token, name, password, code } = req.valid.body;
      const { invitation, organization, account, isExisting } = await findOpenInvitation(token);

      let passwordHash;
      if (isExisting) {
        if (!(await verifyPassword(password, account.passwordHash))) {
          throw unauthorized('INVALID_CREDENTIALS', 'That is not the password for this account.');
        }
        if (!(await passSecondStep(account, code))) {
          res.json({ secondStep: true });
          return;
        }
      } else {
        const checked = z.object({ name: s.personName, password: s.newPassword }).safeParse({ name, password });
        if (!checked.success) {
          throw badRequest(
            'VALIDATION_FAILED',
            'Check the highlighted fields.',
            checked.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
          );
        }
        passwordHash = await hashPassword(password);
      }

      const userId = await inTransaction(() =>
        runInTenant(organization._id, async () => {
          // Claiming the invitation first makes it single-use under concurrent requests.
          const claimed = await Invitation.findOneAndUpdate(
            { _id: invitation._id, status: 'pending', tokenHash: invitation.tokenHash },
            { status: 'accepted' },
          );
          if (!claimed) throw badRequest('TOKEN_INVALID', 'This invitation was already used.');

          let user = account;
          if (!isExisting) {
            if (account) {
              account.set({ name, passwordHash, emailVerifiedAt: new Date() });
              await account.save();
              await AuthToken.deleteMany({ userId: account._id });
              await revokeSessions(account._id);
            } else {
              [user] = await User.create([
                { name, email: invitation.email, passwordHash, emailVerifiedAt: new Date() },
              ]);
            }
          }
          // HR may have created this person's employee record before they had an account.
          const employee = await Employee.findOneAndUpdate({ email: invitation.email, userId: null }, { userId: user._id });
          const { departmentId } = employee ?? invitation;
          const [membership] = await Membership.create([
            { userId: user._id, roleId: invitation.roleId, departmentId },
          ]);
          await recordAudit('invitation.accepted', {
            targetType: 'Membership',
            targetId: membership._id,
            actorId: user._id,
          });
          await Notification.create([
            {
              userId: invitation.invitedBy,
              type: 'invitation.accepted',
              message: `${user.name} joined ${organization.name}.`,
              link: '/app/members',
            },
          ]);
          return user._id;
        }),
      );

      const started = await startSession(userId, { userAgent: req.get('user-agent'), ip: req.ip });
      started.session.organizationId = organization._id;
      await started.session.save();
      await respondWithSession(res, started, 201);
    },
  );

  /* ---------- Members who manage invitations ---------- */

  router.use(authenticate, requireTenant, can('members.invite'));

  router.get('/', async (_req, res) => {
    const invitations = await Invitation.find({ status: 'pending' }).populate(details).sort('-createdAt');
    res.json({ items: invitations.map(present) });
  });

  router.post(
    '/',
    validate({
      body: z.object({ email: s.email, roleId: s.objectId, departmentId: s.objectId.nullable().default(null) }),
    }),
    async (req, res) => {
      const { email, roleId, departmentId } = req.valid.body;
      const { invitation, deliver } = await inTransaction(() => createInvitation(req, { email, roleId, departmentId }));
      deliver();
      await invitation.populate(details);
      res.status(201).json({ invitation: present(invitation) });
    },
  );

  router.post('/:id/resend', validate({ params: s.idParams }), async (req, res) => {
    const invitation = await Invitation.findOne({ _id: req.valid.params.id, status: 'pending' }).populate('roleId');
    if (!invitation) throw notFound('Invitation');
    if (!covers(req.auth.permissions, permissionsOf(invitation.roleId))) {
      throw forbidden('PRIVILEGE_ESCALATION', 'You cannot invite someone with more access than your own.');
    }
    const token = randomToken();
    await inTransaction(async () => {
      invitation.set({ tokenHash: hashToken(token), expiresAt: expiry() });
      await invitation.save();
      await recordAudit('invitation.resent', { targetType: 'Invitation', targetId: invitation._id });
    });
    sendInvitation({
      email: invitation.email,
      organizationName: req.auth.organization.name,
      inviterName: req.auth.user.name,
      token,
    });
    await invitation.populate(details);
    res.json({ invitation: present(invitation) });
  });

  router.delete('/:id', validate({ params: s.idParams }), async (req, res) => {
    await inTransaction(async () => {
      const revoked = await Invitation.findOneAndUpdate(
        { _id: req.valid.params.id, status: 'pending' },
        { status: 'revoked' },
      );
      if (!revoked) throw notFound('Invitation');
      await recordAudit('invitation.revoked', {
        targetType: 'Invitation',
        targetId: revoked._id,
        metadata: { email: revoked.email },
      });
    });
    res.status(204).end();
  });

  return router;
}
