import { randomUUID } from 'node:crypto';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { APP_NAME } from '../config/brand.js';
import { env, isProduction } from '../config/env.js';
import { enterContext, runInTenant } from '../core/context.js';
import { isDuplicateKey } from '../core/db.js';
import { badRequest, conflict, forbidden, HttpError, notFound, unauthorized } from '../core/errors.js';
import { log } from '../core/logger.js';
import { permissionsOf } from '../core/permissions.js';
import { verifyAccessToken } from '../core/tokens.js';
import { Membership, Organization, Session, User } from '../models/index.js';

/** Validates request parts with zod. Handlers read req.valid, which holds only declared fields. */
export const validate = (schemas) => (req, _res, next) => {
  req.valid = {};
  const issues = [];
  for (const [part, schema] of Object.entries(schemas)) {
    const result = schema.safeParse(req[part] ?? {});
    if (result.success) req.valid[part] = result.data;
    else issues.push(...result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  if (issues.length) throw badRequest('VALIDATION_FAILED', 'Check the highlighted fields.', issues);
  next();
};

/** Gives each request an ID that appears in its log lines and in the reply, and logs how it went. */
export function trackRequest(req, res, next) {
  const requestId = randomUUID();
  const started = process.hrtime.bigint();
  const path = req.originalUrl.split('?')[0]; // search text can hold personal data
  res.set('X-Request-Id', requestId);
  enterContext({ requestId }, () => {
    res.on('finish', () => {
      if (!isProduction || path === '/api/health') return;
      log.info('request', { requestId, method: req.method, path, status: res.statusCode, ms: Math.round(Number(process.hrtime.bigint() - started) / 1e6) });
    });
    next();
  });
}

const unavailable = () => new HttpError(503, 'UNAVAILABLE', `${APP_NAME} is not available for a moment. Nothing was saved. Try again shortly.`);

/** Answers at once while the database is away, instead of leaving people waiting for a timeout. */
export function requireDatabase(_req, res, next) {
  if (mongoose.connection.readyState === 1) return next();
  res.set('Retry-After', '5');
  throw unavailable();
}

/** Blocks cross-site browser writes. Matters most for the cookie-based refresh and logout routes. */
export const checkOrigin = (req, _res, next) => {
  const { origin } = req.headers;
  if (origin && origin !== env.APP_URL && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    throw forbidden('BAD_ORIGIN', 'This request came from an untrusted site.');
  }
  next();
};

/** Identifies the user. The session is checked on every request, so revoking it works at once. */
export async function authenticate(req, _res, next) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized();
  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw unauthorized('TOKEN_INVALID', 'Your session expired. Please sign in again.');
  }
  const [session, user] = await Promise.all([
    Session.findOne({ _id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { $gt: new Date() } }),
    User.findById(claims.sub),
  ]);
  if (!session || !user) throw unauthorized('SESSION_REVOKED', 'Your session ended. Please sign in again.');
  req.auth = { user, session, organizationId: claims.org };
  enterContext({ actorId: user._id, ip: req.ip }, next);
}

/**
 * Resolves the organization from the signed token and a live membership, never from
 * client input, then runs the rest of the request inside that tenant's scope.
 */
export async function requireTenant(req, _res, next) {
  const { user, organizationId } = req.auth;
  if (!organizationId) throw forbidden('NO_ORGANIZATION', 'Choose or create a workspace first.');
  const organization = await Organization.findById(organizationId);
  if (organization?.status === 'suspended') {
    throw forbidden('ORGANIZATION_SUSPENDED', `This workspace is suspended. Contact ${APP_NAME} support.`);
  }
  const membership = await runInTenant(organizationId, () =>
    Membership.findOne({ userId: user._id, status: 'active' }).populate('roleId'),
  );
  if (organization?.status !== 'active' || !membership) {
    throw forbidden('NOT_A_MEMBER', 'You are not an active member of this workspace.');
  }
  if (organization.settings.requireTwoStep && !user.twoStep?.enabledAt) {
    throw forbidden('TWO_STEP_REQUIRED', 'This workspace requires two-step verification. Turn it on in your account.');
  }
  Object.assign(req.auth, {
    organization,
    membership,
    role: membership.roleId,
    permissions: permissionsOf(membership.roleId),
  });
  enterContext({ tenantId: organization._id, unscoped: false }, next);
}

/** Requires at least one of the permissions. */
export const can = (...permissions) => (req, _res, next) => {
  if (!permissions.some((p) => req.auth.permissions.includes(p))) throw forbidden();
  next();
};

export const requireSuperAdmin = (req, _res, next) => {
  if (!req.auth.user.isSuperAdmin) throw forbidden();
  next();
};

/** Signed-in people are counted one by one, because a whole office can share an address. */
function personOrAddress(req) {
  try {
    return `user:${verifyAccessToken(req.headers.authorization.slice(7)).sub}`;
  } catch {
    return ipKeyGenerator(req.ip);
  }
}

/** In-memory limits, which suit a single API instance. Use a shared store before scaling out. */
export function createLimiters(enabled) {
  const make = (options) =>
    rateLimit({
      windowMs: 15 * 60_000,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skip: () => !enabled,
      handler: () => {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
      },
      ...options,
    });
  return {
    api: make({ windowMs: 60_000, limit: 300, keyGenerator: personOrAddress }),
    auth: make({ limit: 50 }),
    // Only failures count here, so everyone in an office can sign in at nine o'clock.
    signIn: make({ limit: 50, skipSuccessfulRequests: true }),
    google: make({ limit: 300 }),
    email: make({ limit: 30, keyGenerator: personOrAddress }),
    enquiry: make({ windowMs: 60 * 60_000, limit: 10 }),
    login: make({
      limit: 10,
      skipSuccessfulRequests: true,
      keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email ?? '').trim().toLowerCase()}`,
    }),
  };
}

export const notFoundHandler = () => {
  throw notFound('Endpoint');
};

 
export function errorHandler(err, req, res, _next) {
  let error = err;
  if (isDuplicateKey(err)) error = conflict('DUPLICATE', 'A record with these details already exists.');
  else if (err instanceof mongoose.Error.ValidationError) error = badRequest('VALIDATION_FAILED', 'Some values are invalid.');
  else if (err.type === 'entity.parse.failed') error = badRequest('INVALID_JSON', 'The request body is not valid JSON.');
  else if (err.type === 'entity.too.large') error = new HttpError(413, 'TOO_LARGE', 'The request is too large.');
  else if (err instanceof mongoose.Error.VersionError) error = conflict('CHANGED_MEANWHILE', 'Someone else just changed this. Reload the page and try again.');
  else if (['MongoNetworkError', 'MongoServerSelectionError', 'MongooseServerSelectionError'].includes(err.name)) error = unavailable();
  // Express and its body parser mark problems with the request itself, such as a malformed address.
  else if (!(err instanceof HttpError) && err.status >= 400 && err.status < 500) error = new HttpError(err.status, 'BAD_REQUEST', 'The request could not be read.');

  if (!(error instanceof HttpError)) {
    log.error('Request failed', { method: req.method, path: req.path, err });
    error = new HttpError(500, 'INTERNAL', 'Something went wrong on our side.', isProduction ? undefined : err.message);
  }
  res.status(error.status).json({
    error: { code: error.code, message: error.message, details: error.details, ...(error.status === 500 && { requestId: res.get('X-Request-Id') }) },
  });
}
