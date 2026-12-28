import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { runInTenant } from '../src/core/context.js';
import { connectDatabase } from '../src/core/db.js';
import { outbox } from '../src/core/mailer.js';
import { Role } from '../src/models/index.js';

export const PASSWORD = 'correct-horse-battery';
export const app = createApp({ rateLimiting: false });

/** Each test file gets its own database, so files can run in parallel. */
export async function connect() {
  const url = new URL(process.env.TEST_MONGODB_URI);
  url.pathname = `/test_${randomBytes(6).toString('hex')}`;
  await connectDatabase(url.href);
}
export async function disconnect() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

export const uniqueEmail = (label = 'user') => `${label}-${randomBytes(4).toString('hex')}@example.com`;
export const lastMail = (to) => outbox.findLast((m) => m.to === to);
export const cookieOf = (res) => res.headers['set-cookie']?.[0].split(';')[0];

/** Sends requests as a signed-in user: client.get('/members') etc. */
export function clientFor(res) {
  const client = { ...res.body, cookie: cookieOf(res) };
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    client[method] = (path, body) => {
      const req = request(app)[method](`/api${path}`).set('Authorization', `Bearer ${client.accessToken}`);
      return body === undefined ? req : req.send(body);
    };
  }
  return client;
}

export const post = (path, body) => request(app).post(`/api${path}`).send(body);
export const login = (email, password = PASSWORD) => post('/auth/login', { email, password });

export async function registerCompany(organizationName, email = uniqueEmail('admin')) {
  await post('/auth/register', { organizationName, name: `${organizationName} Admin`, email, password: PASSWORD }).expect(201);
  await post('/auth/verify-email', { token: lastMail(email).token }).expect(200);
  return clientFor(await login(email).expect(200));
}

export const roleId = async (admin, systemKey) =>
  (await runInTenant(admin.organization.id, () => Role.findOne({ systemKey }))).id;

export async function addMember(admin, role, email = uniqueEmail(role)) {
  const id = /^[0-9a-f]{24}$/.test(role) ? role : await roleId(admin, role);
  await admin.post('/invitations', { email, roleId: id }).expect(201);
  const res = await post('/invitations/accept', { token: lastMail(email).token, name: 'New Member', password: PASSWORD });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return clientFor(res);
}

export const memberIdOf = async (admin, member) =>
  (await admin.get('/members')).body.items.find((m) => m.email === member.user.email).id;
