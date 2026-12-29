import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt } from 'node:crypto';
import { APP_NAME } from '../config/brand.js';
import { env } from '../config/env.js';

/* Time-based one-time codes (RFC 6238): six digits, 30 seconds, SHA-1, which every authenticator app supports. */
const STEP_SECONDS = 30;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function toBase32(bytes) {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g).map((chunk) => BASE32[parseInt(chunk.padEnd(5, '0'), 2)]).join('');
}
export const newSecret = () => randomBytes(20);
export const stepAt = (time = Date.now()) => Math.floor(time / 1000 / STEP_SECONDS);

export function codeFor(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac.at(-1) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The step a code belongs to, allowing one either side for clocks that differ, or null. */
export function matchingStep(secret, code, now = Date.now()) {
  const current = stepAt(now);
  return [current, current - 1, current + 1].find((step) => codeFor(secret, step) === code) ?? null;
}

/** What the authenticator app reads from the QR code. */
export const enrolmentUri = (secret, email) =>
  `otpauth://totp/${encodeURIComponent(`${APP_NAME}:${email}`)}?${new URLSearchParams({ secret: toBase32(secret), issuer: APP_NAME })}`;

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // none that look alike
export const newRecoveryCode = () => {
  const part = () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  return `${part()}-${part()}`;
};

/* Unlike passwords, the secret has to be readable, so it is stored encrypted. A copy of the database alone is not enough to make codes. */
const key = Buffer.from(hkdfSync('sha256', env.JWT_SECRET, '', 'syncora two-step secrets', 32));
export function seal(bytes) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
/** Null when it cannot be read, for example after JWT_SECRET changed. Recovery codes still work then. */
export function unseal(text) {
  try {
    const data = Buffer.from(text, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
  } catch {
    return null;
  }
}
