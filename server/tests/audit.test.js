import { afterAll, beforeAll, expect, test } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { sendDueReminders } from '../src/modules/crm/reminders.js';
import { Activity } from '../src/models/index.js';
import { runInTenant } from '../src/core/context.js';
import { addMember, app, connect, disconnect, lastMail, login, post, registerCompany, uniqueEmail } from './helpers.js';

/* Regression tests for defects found in the enterprise audit. IDs refer to docs/enterprise-audit/BUG_TRACKER.md. */
beforeAll(connect);
afterAll(disconnect);

test('BUG-001 a verification link does not activate a password chosen by someone else', async () => {
  const email = uniqueEmail('victim');
  const attacker = 'attacker-password-1';
  await post('/auth/register', { organizationName: 'Trap', name: 'Mallory', email, password: attacker }).expect(201);
  // The owner of the inbox opens the link, but does not know the password it was registered with.
  const { token } = lastMail(email);
  const opened = await post('/auth/verify-email', { token });
  expect(opened.status).toBe(400);
  const guessed = await post('/auth/verify-email', { token, password: 'what-the-owner-would-type' });
  expect(guessed.status).toBe(401);
  expect((await login(email, attacker)).body.error.code).toBe('EMAIL_NOT_VERIFIED');
  // A wrong password does not use up the link.
  await post('/auth/verify-email', { token, password: attacker }).expect(200);
});

test('BUG-002 one busy office does not exhaust the request limit for everybody in it', async () => {
  const limited = createApp();
  const people = [await registerCompany('Office One'), await registerCompany('Office Two')];
  const read = (person) => request(limited).get('/api/notifications').set('Authorization', `Bearer ${person.accessToken}`);
  const statuses = [];
  for (let i = 0; i < 310; i += 1) statuses.push((await read(people[0])).status);
  expect(statuses).toContain(429);
  expect((await read(people[1])).status).toBe(200);
  // Made-up tokens share the limit of their address instead of getting one each.
  const forged = [];
  for (let i = 0; i < 310; i += 1) forged.push((await request(limited).get('/api/notifications').set('Authorization', `Bearer x.${i}.y`)).status);
  expect(forged).toContain(429);
}, 60_000);

test('BUG-003 nobody sets their own salary while someone else can', async () => {
  const admin = await registerCompany('Own Pay');
  const hr = await addMember(admin, 'hr_manager');
  const { employee } = (await admin.post('/hr/employees', { name: 'Hana', email: hr.user.email, designation: 'HR lead', joinedOn: '2026-01-05' }).expect(201)).body;
  const salary = { from: '2026-02', earnings: [{ name: 'Basic', amount: 900_000_00 }] };
  const res = await hr.put(`/hr/salaries/${employee.id}`, salary);
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('OWN_SALARY');
  await admin.put(`/hr/salaries/${employee.id}`, salary).expect(200);
});

test('BUG-004 malformed addresses and unsupported bodies are client errors, not server errors', async () => {
  const admin = await registerCompany('Bad Input');
  const bad = await admin.get('/crm/leads/%E0%A4%A');
  expect(bad.status).toBe(400);
  const encoded = await request(app).post('/api/auth/login').set('Content-Type', 'application/json; charset=nonsense').send('{}');
  expect(encoded.status).toBe(415);
});

test('BUG-005 one broken reminder does not hold up the others', async () => {
  const admin = await registerCompany('Reminders');
  const lead = (await admin.post('/crm/leads', { name: 'Lea' }).expect(201)).body.lead;
  const due = new Date(Date.now() + 1000).toISOString();
  await admin.post('/crm/activities', { type: 'call', subject: 'Works', dueAt: due, leadId: lead.id }).expect(201);
  await runInTenant(admin.organization.id, () =>
    Activity.create([{ type: 'call', subject: 'Broken', dueAt: new Date(0), assigneeId: admin.user.id }]),
  );
  await sendDueReminders(new Date(Date.now() + 5000)).catch(() => {});
  const { items } = (await admin.get('/notifications')).body;
  expect(items.map((n) => n.message)).toContain('Due now: Works');
});

test('BUG-007 a lost database is reported at once, and as temporary', async () => {
  const admin = await registerCompany('Outage');
  Object.defineProperty(mongoose.connection, 'readyState', { get: () => 0, configurable: true });
  const res = await admin.get('/crm/leads');
  delete mongoose.connection.readyState; // back to the real one
  expect([res.status, res.body.error.code, res.headers['retry-after']]).toEqual([503, 'UNAVAILABLE', '5']);
  await admin.get('/crm/leads').expect(200);
});
