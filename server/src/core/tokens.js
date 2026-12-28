import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const ACCESS_TTL_SECONDS = 15 * 60;

export const randomToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');
export const sameHash = (a, b) =>
  Boolean(a && b) && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const hashPassword = (password) => bcrypt.hash(password, env.BCRYPT_ROUNDS);

let decoy;
/** Always spends one bcrypt comparison, so a missing account takes as long as a wrong password. */
export async function verifyPassword(password, hash) {
  decoy ??= hashPassword(randomToken());
  const ok = await bcrypt.compare(password, hash ?? (await decoy));
  return Boolean(hash) && ok;
}

export const signAccessToken = ({ userId, sessionId, organizationId }) =>
  jwt.sign(
    { sid: String(sessionId), org: organizationId ? String(organizationId) : null },
    env.JWT_SECRET,
    { subject: String(userId), expiresIn: ACCESS_TTL_SECONDS, algorithm: 'HS256', issuer: 'syncora' },
  );

export const verifyAccessToken = (token) =>
  jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'syncora' });
