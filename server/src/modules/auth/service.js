import { runInTenant } from '../../core/context.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, forbidden, unauthorized } from '../../core/errors.js';
import * as mailer from '../../core/mailer.js';
import { permissionsOf } from '../../core/permissions.js';
import { hashPassword, hashToken, randomToken, sameHash, signAccessToken, verifyPassword } from '../../core/tokens.js';
import { AuthToken, Membership, Organization, Session, User } from '../../models/index.js';
import { useCode } from './two-step.js';
import { createOrganization, listWorkspaces, presentOrganization } from '../organizations/service.js';

const HOUR = 3_600_000;
export const SESSION_TTL = 14 * 24 * HOUR;
const TOKEN_TTL = { verify_email: 24 * HOUR, reset_password: HOUR };
// Two tabs can refresh at the same moment with the same cookie. That is not token theft.
const ROTATION_GRACE = 10_000;

/* ---------- One-time email tokens ---------- */

async function issueToken(userId, type) {
  const token = randomToken();
  await AuthToken.deleteMany({ userId, type });
  await AuthToken.create([{ userId, type, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TOKEN_TTL[type]) }]);
  return token;
}

async function consumeToken(token, type) {
  const found = await AuthToken.findOneAndDelete({ tokenHash: hashToken(token), type, expiresAt: { $gt: new Date() } });
  if (!found) throw badRequest('TOKEN_INVALID', 'This link is invalid, expired or already used.');
  return found.userId;
}

/* ---------- Registration ---------- */

/** Responds the same way whether or not the address is taken; only the inbox owner learns which. */
export async function register({ organizationName, name, email, password }) {
  const passwordHash = await hashPassword(password);
  const existing = await User.findOne({ email });
  if (existing?.emailVerifiedAt) {
    mailer.sendAccountExists(existing);
    return;
  }
  const { user, token } = await inTransaction(async () => {
    let user = await User.findOne({ email });
    if (user) {
      // Never verified, so nobody has proven they own it. The latest registration wins.
      user.set({ name, passwordHash });
      await user.save();
      await Organization.updateOne({ createdBy: user._id, status: 'pending' }, { name: organizationName });
    } else {
      [user] = await User.create([{ name, email, passwordHash }]);
      await createOrganization({ name: organizationName, userId: user._id, status: 'pending' });
    }
    return { user, token: await issueToken(user._id, 'verify_email') };
  });
  mailer.sendVerification(user, token);
}

/**
 * The link proves who owns the inbox, and the password who registered. Asking for both stops
 * someone from registering another person's address and waiting for them to click.
 */
export async function verifyEmail({ token, password }, client) {
  const pending = await AuthToken.findOne({ tokenHash: hashToken(token), type: 'verify_email', expiresAt: { $gt: new Date() } });
  const user = pending && (await User.findById(pending.userId).select('+passwordHash'));
  if (user && !(await verifyPassword(password, user.passwordHash))) {
    throw unauthorized('INVALID_CREDENTIALS', 'That is not the password this account was created with. If you did not sign up, close this page.');
  }
  const verified = await inTransaction(async () => {
    const userId = await consumeToken(token, 'verify_email');
    await User.updateOne({ _id: userId }, { emailVerifiedAt: new Date() });
    await Organization.updateMany({ createdBy: userId, status: 'pending' }, { status: 'active' });
    return userId;
  });
  return startSession(verified, client);
}

export async function resendVerification(email) {
  const user = await User.findOne({ email });
  if (user && !user.emailVerifiedAt) {
    mailer.sendVerification(user, await issueToken(user._id, 'verify_email'));
  }
}

/* ---------- Sessions ---------- */

export async function startSession(userId, { userAgent, ip, remember = true }) {
  const last = await Session.findOne({ userId, organizationId: { $ne: null } }).sort('-lastUsedAt');
  const workspaces = await listWorkspaces(userId);
  const usable = workspaces.filter((w) => w.status === 'active');
  const chosen = usable.find((w) => w.id === String(last?.organizationId)) ?? usable[0] ?? workspaces[0];

  const secret = randomToken();
  const session = await Session.create({
    userId,
    organizationId: chosen?.id ?? null,
    refreshHash: hashToken(secret),
    userAgent: userAgent?.slice(0, 300),
    ip,
    remember,
    lastUsedAt: new Date(),
    expiresAt: new Date(Date.now() + SESSION_TTL),
  });
  return { session, refreshToken: `${session.id}.${secret}` };
}

/** After the password. Returns false when a code is needed but was not sent. */
export async function passSecondStep(user, code) {
  if (!user.twoStep?.enabledAt) return true;
  if (!code) return false;
  await useCode(user._id, code);
  return true;
}

/** Null means the password was right and the code is still missing. */
export async function login({ email, password, code }, client) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!(await verifyPassword(password, user?.passwordHash))) {
    throw unauthorized('INVALID_CREDENTIALS', 'The email or password is incorrect.');
  }
  if (!user.emailVerifiedAt) {
    throw forbidden('EMAIL_NOT_VERIFIED', 'Verify your email before signing in.');
  }
  if (!(await passSecondStep(user, code))) return null;
  return startSession(user._id, client);
}

/** Swaps the refresh token for a new one. Replaying an old token ends the session. */
export async function refresh(cookie) {
  const [sessionId, secret] = (cookie ?? '').split('.');
  if (!/^[0-9a-f]{24}$/.test(sessionId) || !secret) throw unauthorized();
  const presented = hashToken(secret);
  const live = { _id: sessionId, revokedAt: null, expiresAt: { $gt: new Date() } };

  const next = randomToken();
  const rotated = await Session.findOneAndUpdate(
    { ...live, refreshHash: presented },
    { refreshHash: hashToken(next), previousHash: presented, rotatedAt: new Date(), lastUsedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (rotated) return { session: rotated, refreshToken: `${sessionId}.${next}` };

  const session = await Session.findOne(live);
  if (!session) throw unauthorized('SESSION_REVOKED', 'Your session ended. Please sign in again.');
  if (sameHash(session.previousHash, presented) && Date.now() - session.rotatedAt < ROTATION_GRACE) {
    return { session, refreshToken: null };
  }
  await Session.updateOne({ _id: sessionId }, { revokedAt: new Date() });
  throw unauthorized('SESSION_REVOKED', 'Your session ended. Please sign in again.');
}

export const revokeSessions = (userId, filter = {}) =>
  Session.updateMany({ userId, revokedAt: null, ...filter }, { revokedAt: new Date() });

export async function switchOrganization(session, organizationId) {
  const workspaces = await listWorkspaces(session.userId);
  if (!workspaces.some((w) => w.id === organizationId)) {
    throw forbidden('NOT_A_MEMBER', 'You are not an active member of this workspace.');
  }
  session.organizationId = organizationId;
  await session.save();
}

/** Everything the web app needs after sign-in, refresh or a workspace switch. */
export async function describeSession(session) {
  const { userId, organizationId } = session;
  const user = await User.findById(userId);
  const workspaces = await listWorkspaces(userId);
  const result = {
    accessToken: signAccessToken({ userId, sessionId: session._id, organizationId }),
    user: { id: user.id, name: user.name, email: user.email, isSuperAdmin: user.isSuperAdmin, twoStep: Boolean(user.twoStep?.enabledAt) },
    workspaces,
    organization: null,
    role: null,
    permissions: [],
  };
  if (workspaces.some((w) => w.id === String(organizationId))) {
    const organization = await Organization.findById(organizationId);
    const membership = await runInTenant(organizationId, () =>
      Membership.findOne({ userId, status: 'active' }).populate('roleId'),
    );
    result.organization = presentOrganization(organization);
    if (organization.status === 'active' && membership) {
      result.role = membership.roleId && { id: membership.roleId.id, name: membership.roleId.name };
      result.permissions = permissionsOf(membership.roleId);
    }
  }
  return result;
}

/* ---------- Passwords ---------- */

export async function requestPasswordReset(email) {
  const user = await User.findOne({ email });
  if (user?.emailVerifiedAt) mailer.sendPasswordReset(user, await issueToken(user._id, 'reset_password'));
}

export async function resetPassword({ token, password }) {
  const passwordHash = await hashPassword(password);
  await inTransaction(async () => {
    const userId = await consumeToken(token, 'reset_password');
    await User.updateOne({ _id: userId }, { passwordHash });
    await revokeSessions(userId);
  });
}

export async function changePassword({ user, session, currentPassword, newPassword }) {
  const { passwordHash } = await User.findById(user._id).select('+passwordHash');
  if (!(await verifyPassword(currentPassword, passwordHash))) {
    throw badRequest('WRONG_PASSWORD', 'Your current password is incorrect.', [
      { field: 'currentPassword', message: 'This password is incorrect' },
    ]);
  }
  const nextHash = await hashPassword(newPassword);
  await inTransaction(async () => {
    await User.updateOne({ _id: user._id }, { passwordHash: nextHash });
    await AuthToken.deleteMany({ userId: user._id, type: 'reset_password' });
    await revokeSessions(user._id, { _id: { $ne: session._id } });
  });
}
