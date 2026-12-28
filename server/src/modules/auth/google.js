import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { randomToken, sameHash } from '../../core/tokens.js';
import { User } from '../../models/index.js';

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REDIRECT_URI = `${env.APP_URL}/api/auth/google/callback`;

/** A failure the login page can explain. The code ends up in its address. */
export class GoogleError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.code = code;
  }
}

/** Starts a sign-in. `flow` stays in the browser's cookie and must match when Google sends it back. */
export function beginGoogle(remember) {
  if (!env.GOOGLE_CLIENT_ID) throw new GoogleError('unavailable');
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), remember };
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { flow, url: url.href };
}

/** Checks Google's answer and returns the verified profile. */
export async function finishGoogle({ code, state, error }, flow) {
  if (error === 'access_denied') throw new GoogleError('cancelled');
  if (typeof code !== 'string' || typeof state !== 'string' || !sameHash(state, flow?.state)) throw new GoogleError('failed');

  let claims;
  try {
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        code,
        code_verifier: flow.verifier,
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT_URI,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(`Google answered ${response.status}: ${body.error}`);
    // Comes straight from Google over HTTPS, which OpenID Connect accepts in place of a signature check.
    claims = jwt.decode(body.id_token);
  } catch (err) {
    throw new GoogleError('failed', err);
  }
  const valid =
    claims?.sub &&
    ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) &&
    claims.aud === env.GOOGLE_CLIENT_ID &&
    claims.exp * 1000 > Date.now() &&
    claims.nonce === flow.nonce;
  if (!valid) throw new GoogleError('failed');
  return claims;
}

/** Google does not say whether it asked for a second step, so those accounts sign in with their password and code. */
function withoutSecondStep(user) {
  if (user.twoStep?.enabledAt) throw new GoogleError('two_step');
  return user;
}

/** Finds the Syncora account for a Google profile, and links the two the first time. */
export async function userForGoogle({ sub, email, email_verified: verified, hd }) {
  const linked = await User.findOne({ googleId: sub });
  if (linked) return withoutSecondStep(linked);

  const address = email?.toLowerCase();
  // An unverified Syncora account may have been registered by someone else, so it is never linked.
  const user = address && verified === true && (await User.findOne({ email: address, emailVerifiedAt: { $ne: null } }));
  if (!user) throw new GoogleError('no_account');
  // Google vouches for who owns an inbox now only for Gmail and Workspace addresses.
  if ((!address.endsWith('@gmail.com') && !hd) || user.googleId) throw new GoogleError('use_password');
  withoutSecondStep(user);
  user.googleId = sub;
  await user.save();
  return user;
}
