import { Router } from 'express';
import { z } from 'zod';
import { env, isProduction } from '../../config/env.js';
import { notFound } from '../../core/errors.js';
import { log } from '../../core/logger.js';
import * as s from '../../core/schemas.js';
import { authenticate, validate } from '../../middleware/index.js';
import { Session, User } from '../../models/index.js';
import { beginGoogle, finishGoogle, GoogleError, userForGoogle } from './google.js';
import * as auth from './service.js';
import * as twoStep from './two-step.js';

const COOKIE = 'syncora_refresh';
const cookieOptions = {
  httpOnly: true,
  secure: isProduction || env.COOKIE_SAMESITE === 'none',
  sameSite: env.COOKIE_SAMESITE,
  path: '/api/auth',
};
/** Without "remember me", the cookie has no end date, so it lasts until the browser is closed. */
const setCookie = (res, session, token) =>
  res.cookie(COOKIE, token, { ...cookieOptions, ...(session.remember !== false && { expires: session.expiresAt }) });
const clearCookie = (res) => res.clearCookie(COOKIE, cookieOptions);
const GOOGLE_COOKIE = 'syncora_google';
const parseFlow = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};
const clientInfo = (req) => ({ userAgent: req.get('user-agent'), ip: req.ip });

/** Signs the browser in: refresh token in an httpOnly cookie, access token in the body. */
export async function respondWithSession(res, { session, refreshToken }, status = 200) {
  if (refreshToken) setCookie(res, session, refreshToken);
  res.set('Cache-Control', 'no-store').status(status).json(await auth.describeSession(session));
}

export default function authRoutes(limiters) {
  const router = Router();
  const emailOnly = validate({ body: z.object({ email: s.email }) });

  router.post(
    '/register',
    limiters.auth,
    validate({
      body: z.object({ organizationName: s.organizationName, name: s.personName, email: s.email, password: s.newPassword }),
    }),
    async (req, res) => {
      await auth.register(req.valid.body);
      res.status(201).json({ message: 'Check your email to continue.' });
    },
  );

  router.post('/verify-email', limiters.auth, validate({ body: z.object({ token: s.token, password: s.existingPassword }) }), async (req, res) =>
    respondWithSession(res, await auth.verifyEmail(req.valid.body, clientInfo(req))),
  );

  router.post('/resend-verification', limiters.auth, emailOnly, async (req, res) => {
    await auth.resendVerification(req.valid.body.email);
    res.json({ message: 'If this account still needs verification, a new link is on its way.' });
  });

  router.post(
    '/login',
    limiters.signIn,
    limiters.login,
    validate({ body: z.object({ email: s.email, password: s.existingPassword, code: s.secondStepCode.optional(), remember: z.boolean().default(true) }) }),
    async (req, res) => {
      const started = await auth.login(req.valid.body, { ...clientInfo(req), remember: req.valid.body.remember });
      if (started) await respondWithSession(res, started);
      else res.json({ secondStep: true });
    },
  );

  /* ---------- Google. These are page visits, so every outcome is a redirect. ---------- */

  const flowCookie = { ...cookieOptions, sameSite: 'lax', path: '/api/auth/google' };
  const toLogin = (res, err) => {
    const code = err instanceof GoogleError ? err.code : 'failed';
    if (code === 'failed') log.error('Google sign-in failed', { reason: err.cause?.message ?? err.message });
    res.redirect(`/login?google=${code}`);
  };

  router.get('/google', limiters.google, (req, res) => {
    try {
      const { flow, url } = beginGoogle(req.query.remember !== '0');
      res.cookie(GOOGLE_COOKIE, JSON.stringify(flow), { ...flowCookie, maxAge: 10 * 60_000 });
      res.set('Cache-Control', 'no-store').redirect(url);
    } catch (err) {
      toLogin(res, err);
    }
  });

  router.get('/google/callback', limiters.google, async (req, res) => {
    res.clearCookie(GOOGLE_COOKIE, flowCookie).set('Cache-Control', 'no-store');
    try {
      const flow = parseFlow(req.cookies[GOOGLE_COOKIE]);
      const user = await userForGoogle(await finishGoogle(req.query, flow));
      const { session, refreshToken } = await auth.startSession(user._id, { ...clientInfo(req), remember: flow.remember });
      setCookie(res, session, refreshToken);
      res.redirect('/app');
    } catch (err) {
      toLogin(res, err);
    }
  });

  router.post('/refresh', async (req, res) => {
    try {
      await respondWithSession(res, await auth.refresh(req.cookies[COOKIE]));
    } catch (err) {
      if (err.status === 401) clearCookie(res);
      throw err;
    }
  });

  router.post('/forgot-password', limiters.auth, emailOnly, async (req, res) => {
    await auth.requestPasswordReset(req.valid.body.email);
    res.json({ message: 'If an account uses this address, a reset link is on its way.' });
  });

  router.post(
    '/reset-password',
    limiters.auth,
    validate({ body: z.object({ token: s.token, password: s.newPassword }) }),
    async (req, res) => {
      await auth.resetPassword(req.valid.body);
      res.json({ message: 'Password changed. Sign in with your new password.' });
    },
  );

  /* ---------- Signed-in user ---------- */

  router.use(authenticate);

  router.post('/logout', async (req, res) => {
    await auth.revokeSessions(req.auth.user._id, { _id: req.auth.session._id });
    clearCookie(res);
    res.status(204).end();
  });

  router.post(
    '/switch-organization',
    validate({ body: z.object({ organizationId: s.objectId }) }),
    async (req, res) => {
      await auth.switchOrganization(req.auth.session, req.valid.body.organizationId);
      await respondWithSession(res, { session: req.auth.session });
    },
  );

  router.patch('/profile', validate({ body: z.object({ name: s.personName }) }), async (req, res) => {
    await User.updateOne({ _id: req.auth.user._id }, { name: req.valid.body.name });
    res.json({ name: req.valid.body.name });
  });

  router.post(
    '/change-password',
    limiters.auth,
    validate({ body: z.object({ currentPassword: s.existingPassword, newPassword: s.newPassword }) }),
    async (req, res) => {
      await auth.changePassword({ user: req.auth.user, session: req.auth.session, ...req.valid.body });
      res.json({ message: 'Password changed. Your other sessions were signed out.' });
    },
  );

  /* ---------- Two-step verification ---------- */

  router.post('/two-step/setup', limiters.auth, validate({ body: z.object({ password: s.existingPassword }) }), async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await twoStep.beginSetup(req.auth.user._id, req.valid.body.password));
  });
  router.post('/two-step/enable', limiters.auth, validate({ body: z.object({ code: s.secondStepCode }) }), async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await twoStep.finishSetup(req.auth.user, req.auth.session, req.valid.body.code));
  });
  router.post('/two-step/disable', limiters.auth, validate({ body: z.object({ password: s.existingPassword, code: s.secondStepCode }) }), async (req, res) => {
    await twoStep.turnOff(req.auth.user, req.valid.body);
    res.json({ message: 'Two-step verification is off.' });
  });

  router.get('/sessions', async (req, res) => {
    const sessions = await Session.find({
      userId: req.auth.user._id,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }).sort('-lastUsedAt');
    res.json({
      items: sessions.map((x) => ({
        id: x.id,
        userAgent: x.userAgent,
        ip: x.ip,
        lastUsedAt: x.lastUsedAt,
        current: x.id === req.auth.session.id,
      })),
    });
  });

  router.delete('/sessions/:id', validate({ params: s.idParams }), async (req, res) => {
    const { modifiedCount } = await auth.revokeSessions(req.auth.user._id, { _id: req.valid.params.id });
    if (!modifiedCount) throw notFound('Session');
    res.status(204).end();
  });

  return router;
}
