import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AuthToken, Organization, Session, User } from '../src/models/index.js';
import {
  app, clientFor, connect, cookieOf, disconnect, lastMail, login, PASSWORD, post, registerCompany, uniqueEmail,
} from './helpers.js';

beforeAll(connect);
afterAll(disconnect);

const refresh = (cookie) => request(app).post('/api/auth/refresh').set('Cookie', cookie);

describe('registration and verification', () => {
  test('creates a workspace that opens only after email verification', async () => {
    const email = uniqueEmail();
    const res = await post('/auth/register', { organizationName: 'Acme', name: 'Asha', email, password: PASSWORD });
    expect(res.status).toBe(201);
    expect((await login(email)).body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const { token } = lastMail(email);
    await post('/auth/verify-email', { token, password: PASSWORD }).expect(200);
    await post('/auth/verify-email', { token, password: PASSWORD }).expect(400); // single use

    const { body } = await login(email).expect(200);
    expect(body.organization).toMatchObject({ name: 'Acme', status: 'active' });
    expect(body.role.name).toBe('Organization admin');
    expect(JSON.stringify(body)).not.toContain('passwordHash');
  });

  test('does not reveal that an address is registered', async () => {
    const admin = await registerCompany('Taken');
    const payload = { organizationName: 'Copy', name: 'X', password: PASSWORD };
    const taken = await post('/auth/register', { ...payload, email: admin.user.email });
    const free = await post('/auth/register', { ...payload, email: uniqueEmail() });
    expect([taken.status, taken.body]).toEqual([free.status, free.body]);
    expect(lastMail(admin.user.email).subject).toMatch(/already have/);
    expect(await Organization.countDocuments({ name: 'Copy' })).toBe(1);
  });

  test('registering an unverified address again replaces the earlier attempt', async () => {
    const email = uniqueEmail();
    const base = { name: 'X', email };
    await post('/auth/register', { ...base, organizationName: 'First', password: 'first-password' });
    const { token: stale } = lastMail(email);
    await post('/auth/register', { ...base, organizationName: 'Second', password: PASSWORD });
    await post('/auth/verify-email', { token: stale, password: PASSWORD }).expect(400);
    await post('/auth/verify-email', { token: lastMail(email).token, password: PASSWORD }).expect(200);
    await login(email, 'first-password').expect(401);
    expect((await login(email)).body.workspaces.map((w) => w.name)).toEqual(['Second']);
  });

  test('rejects weak or malformed input with field details', async () => {
    const res = await post('/auth/register', { organizationName: 'A', name: '', email: 'nope', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual(['email', 'name', 'organizationName', 'password']);
    await post('/auth/login', { email: { $ne: null }, password: { $ne: null } }).expect(400);
  });
});

describe('sign-in and sessions', () => {
  test('wrong password and unknown account look identical', async () => {
    const admin = await registerCompany('Same');
    const wrong = await login(admin.user.email, 'wrong-password');
    const unknown = await login(uniqueEmail());
    expect(wrong.status).toBe(401);
    expect([unknown.status, unknown.body]).toEqual([wrong.status, wrong.body]);
  });

  test('the refresh cookie is httpOnly, limited to auth routes and stored hashed', async () => {
    const admin = await registerCompany('Cookie');
    const res = await login(admin.user.email);
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/);
    expect(res.headers['set-cookie'][0]).toMatch(/Path=\/api\/auth/);
    const [id, secret] = cookieOf(res).split('=')[1].split('.');
    expect((await Session.findById(id)).refreshHash).not.toBe(secret);
  });

  test('without "remember me" the cookie ends with the browser, also after a refresh', async () => {
    const { email } = (await registerCompany('Forgetful')).user;
    const signIn = (extra) => post('/auth/login', { email, password: PASSWORD, ...extra }).expect(200);
    expect((await signIn({})).headers['set-cookie'][0]).toMatch(/Expires=/);
    const res = await signIn({ remember: false });
    expect(res.headers['set-cookie'][0]).not.toMatch(/Expires=|Max-Age=/);
    const renewed = await post('/auth/refresh').set('Cookie', cookieOf(res)).expect(200);
    expect(renewed.headers['set-cookie'][0]).not.toMatch(/Expires=|Max-Age=/);
  });

  test('refresh rotates the token and tolerates two tabs refreshing together', async () => {
    const { cookie } = await registerCompany('Rotate');
    const [a, b] = await Promise.all([refresh(cookie), refresh(cookie)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const cookies = [cookieOf(a), cookieOf(b)].filter(Boolean);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).not.toBe(cookie);
    await refresh(cookies[0]).expect(200);
  });

  test('replaying an old refresh token ends the session', async () => {
    const admin = await registerCompany('Replay');
    const { cookie } = admin;
    const second = cookieOf(await refresh(cookie).expect(200));
    const third = cookieOf(await refresh(second).expect(200));
    await refresh(cookie).expect(401);
    await refresh(third).expect(401);
    await admin.get('/members').expect(401);
  });

  test('a rotated token is rejected once the grace period is over', async () => {
    const { cookie } = await registerCompany('Grace');
    await refresh(cookie).expect(200);
    await Session.updateMany({}, { rotatedAt: new Date(Date.now() - 60_000) });
    await refresh(cookie).expect(401);
  });

  test('logout ends access at once', async () => {
    const admin = await registerCompany('Logout');
    await admin.post('/auth/logout').expect(204);
    await admin.get('/members').expect(401);
    await refresh(admin.cookie).expect(401);
  });

  test('users can list and end only their own sessions', async () => {
    const admin = await registerCompany('Sessions');
    const other = await registerCompany('Other');
    const phone = clientFor(await login(admin.user.email));
    const { items } = (await admin.get('/auth/sessions')).body;
    expect(items).toHaveLength(2);
    const phoneId = items.find((s) => !s.current).id;
    await other.delete(`/auth/sessions/${phoneId}`).expect(404);
    await admin.delete(`/auth/sessions/${phoneId}`).expect(204);
    await phone.get('/members').expect(401);
    await admin.get('/members').expect(200);
  });

  test('rejects forged and unsigned access tokens', async () => {
    const admin = await registerCompany('Forge');
    const claims = jwt.decode(admin.accessToken);
    for (const token of [jwt.sign(claims, 'x'.repeat(40)), jwt.sign(claims, '', { algorithm: 'none' }), 'junk']) {
      await request(app).get('/api/members').set('Authorization', `Bearer ${token}`).expect(401);
    }
    await request(app).get('/api/members').expect(401);
  });

  test('blocks writes sent from another website', async () => {
    const { cookie } = await registerCompany('Csrf');
    const res = await refresh(cookie).set('Origin', 'https://evil.example');
    expect(res.body.error.code).toBe('BAD_ORIGIN');
    await refresh(cookie).set('Origin', 'http://localhost:5173').expect(200);
  });

  test('limits repeated sign-in failures', async () => {
    const limited = createApp({ rateLimiting: true });
    const attempt = () =>
      request(limited).post('/api/auth/login').send({ email: 'victim@example.com', password: 'guess' });
    for (let i = 0; i < 10; i += 1) await attempt().expect(401);
    expect((await attempt()).body.error.code).toBe('RATE_LIMITED');
  });
});

describe('passwords', () => {
  test('reset works once and signs out every session', async () => {
    const admin = await registerCompany('Reset');
    const { email } = admin.user;
    await post('/auth/forgot-password', { email }).expect(200);
    const { token } = lastMail(email);
    const password = 'a-brand-new-password';
    await post('/auth/reset-password', { token, password }).expect(200);
    await post('/auth/reset-password', { token, password: 'another-password' }).expect(400);
    await admin.get('/members').expect(401);
    await login(email).expect(401);
    await login(email, password).expect(200);
  });

  test('expired reset links fail', async () => {
    const admin = await registerCompany('Expired');
    await post('/auth/forgot-password', { email: admin.user.email });
    const user = await User.findOne({ email: admin.user.email });
    await AuthToken.updateMany({ userId: user._id }, { expiresAt: new Date(Date.now() - 1000) });
    const { token } = lastMail(admin.user.email);
    await post('/auth/reset-password', { token, password: 'a-brand-new-password' }).expect(400);
  });

  test('a verification token cannot reset a password', async () => {
    const email = uniqueEmail();
    await post('/auth/register', { organizationName: 'Mix', name: 'X', email, password: PASSWORD });
    await post('/auth/reset-password', { token: lastMail(email).token, password: 'a-brand-new-password' }).expect(400);
  });

  test('changing the password needs the current one and ends other sessions', async () => {
    const admin = await registerCompany('Change');
    const phone = clientFor(await login(admin.user.email));
    const newPassword = 'a-brand-new-password';
    await admin.post('/auth/change-password', { currentPassword: 'wrong', newPassword }).expect(400);
    await admin.post('/auth/change-password', { currentPassword: PASSWORD, newPassword }).expect(200);
    await phone.get('/members').expect(401);
    await admin.get('/members').expect(200);
  });
});
