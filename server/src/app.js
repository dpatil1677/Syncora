import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { env, isProduction } from './config/env.js';
import { localMail } from './core/mailer.js';
import {
  authenticate,
  checkOrigin,
  createLimiters,
  errorHandler,
  notFoundHandler,
  requireDatabase,
  requireTenant,
  trackRequest,
} from './middleware/index.js';
import auditRoutes from './modules/audit/routes.js';
import authRoutes from './modules/auth/routes.js';
import crmRoutes from './modules/crm/index.js';
import dashboardRoutes from './modules/dashboard/routes.js';
import departmentRoutes from './modules/departments/routes.js';
import enquiryRoutes from './modules/enquiries/routes.js';
import erpRoutes from './modules/erp/index.js';
import hrRoutes from './modules/hr/index.js';
import invitationRoutes from './modules/invitations/routes.js';
import memberRoutes from './modules/members/routes.js';
import notificationRoutes from './modules/notifications/routes.js';
import organizationRoutes from './modules/organizations/routes.js';
import platformRoutes from './modules/platform/routes.js';
import roleRoutes from './modules/roles/routes.js';
import searchRoutes from './modules/search/routes.js';

export function createApp({ rateLimiting = true } = {}) {
  const app = express();
  const limiters = createLimiters(rateLimiting);

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(trackRequest);
  app.use(
    helmet({ contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'https:'] } } }),
  );
  if (env.APP_STAGE === 'staging') {
    app.use((_req, res, next) => {
      res.set('X-Robots-Tag', 'noindex, nofollow');
      next();
    });
  }
  app.use(cors({ origin: env.APP_URL, credentials: true }));

  app.get('/api/health', (_req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'unavailable' });
  });

  const parseBody = express.json({ limit: '100kb' });
  // The import accepts larger files, and reads them only after checking who is asking.
  const parseSmallBody = (req, res, next) => (req.path === '/crm/leads/import' ? next() : parseBody(req, res, next));
  app.use('/api', limiters.api, requireDatabase, checkOrigin, parseSmallBody, cookieParser());

  app.use('/api/auth', authRoutes(limiters));
  app.use('/api/organizations', organizationRoutes);
  app.use('/api/invitations', invitationRoutes(limiters));
  app.use('/api/enquiries', enquiryRoutes(limiters));
  app.use('/api/platform', platformRoutes);

  // Tenant modules.
  const tenant = [authenticate, requireTenant];
  app.use('/api/dashboard', tenant, dashboardRoutes);
  app.use('/api/search', tenant, searchRoutes);
  app.use('/api/members', tenant, memberRoutes);
  app.use('/api/roles', tenant, roleRoutes);
  app.use('/api/departments', tenant, departmentRoutes);
  app.use('/api/notifications', tenant, notificationRoutes);
  app.use('/api/audit-logs', tenant, auditRoutes);

  app.use('/api/crm', tenant, crmRoutes(limiters));
  app.use('/api/erp', tenant, erpRoutes(limiters));
  app.use('/api/hr', tenant, hrRoutes(limiters));

  // Lets the web app show links that could not be emailed. Exists only in local development, and answers only this computer.
  if (localMail) {
    app.get('/api/local-mail', (req, res) => {
      const here = req.hostname === 'localhost' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      const mail = here && localMail.find((m) => m.to === String(req.query.to).trim().toLowerCase());
      res.set('Cache-Control', 'no-store').json(mail || null);
    });
  }

  app.use('/api', notFoundHandler);

  // In production the API can also serve the built web app, which keeps cookies same-site.
  const webRoot = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (isProduction && existsSync(webRoot)) {
    // The web app reads data-stage to show the staging badge.
    const page = readFileSync(`${webRoot}/index.html`, 'utf8').replace('<html', `<html${env.APP_STAGE ? ` data-stage="${env.APP_STAGE}"` : ''}`);
    // Built files have a hash in their name, so they never change. A missing one belongs to an older release.
    app.use('/assets', express.static(`${webRoot}/assets`, { immutable: true, maxAge: '1y' }), (_req, res) => res.sendStatus(404));
    app.use(express.static(webRoot, { index: false }));
    app.get('/{*path}', (_req, res) => res.set('Cache-Control', 'no-cache').type('html').send(page));
  }

  app.use(errorHandler);
  return app;
}
