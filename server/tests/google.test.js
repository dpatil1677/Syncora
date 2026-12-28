import { afterAll, afterEach, beforeAll, describe, expect, jest, test } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { User } from '../src/models/index.js';
import { app, connect, cookieOf, disconnect, PASSWORD, post, registerCompany } from './helpers.js';

const realFetch = globalThis.fetch;
beforeAll(connect);
afterAll(disconnect);
afterEach(() => {
  globalThis.fetch = realFetch;
});

const begin = async (query = '') => {
  const res = await request(app).get(`/api/auth/google${query}`).expect(302);
  return { url: new URL(res.headers.location), cookie: cookieOf(res), raw: res.headers['set-cookie'][0] };
};
/** Plays Google: answers the code exchange with these claims, then sends the browser back. */
const signIn = async (claims, { query = '', state, cookie, ok = true } = {}) => {
  const started = await begin(query);
  const params = started.url.searchParams;
  const token = jwt.sign(
    { iss: 'https://accounts.google.com', aud: 'test-client', nonce: params.get('nonce'), email_verified: true, exp: Date.now() / 1000 + 60, ...claims },
    'only-google-knows',
  );
  globalThis.fetch = jest.fn(async () => ({ ok, status: ok ? 200 : 400, json: async () => (ok ? { id_token: token } : { error: 'invalid_grant' }) }));
  return request(app)
    .get('/api/auth/google/callback')
    .query({ code: 'one-time-code', state: state ?? params.get('state') })
    .set('Cookie', cookie ?? started.cookie)
    .expect(302);
};
const sessionOf = (res) => res.headers['set-cookie'].find((c) => c.startsWith('syncora_refresh='));
const expectRefused = (res, code) => {
  expect(res.headers.location).toBe(`/login?google=${code}`);
  expect(sessionOf(res)).toBeUndefined();
};
const gmail = (label) => `${label}-${Math.random().toString(36).slice(2)}@gmail.com`;

describe('Google sign-in', () => {
  test('sends the browser to Google with state, nonce and PKCE', async () => {
    const { url, raw } = await begin();
    expect(url.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'test-client',
      redirect_uri: 'http://localhost:5173/api/auth/google/callback',
      code_challenge_method: 'S256',
    });
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Lax/);
  });

  test('links the account by email once, then follows the Google ID', async () => {
    const email = gmail('owner');
    await registerCompany('Google Co', email);
    const first = await signIn({ sub: 'g-1', email: email.toUpperCase() });
    expect(first.headers.location).toBe('/app');
    const session = await post('/auth/refresh').set('Cookie', sessionOf(first).split(';')[0]).expect(200);
    expect(session.body.user.email).toBe(email);
    // The Google address changed later. It is still the same person.
    expect((await signIn({ sub: 'g-1', email: 'renamed@gmail.com' })).headers.location).toBe('/app');
    // Another Google account cannot take over the link.
    expectRefused(await signIn({ sub: 'g-2', email }), 'use_password');
    await post('/auth/login', { email, password: PASSWORD }).expect(200);
  });

  test('honors "remember me"', async () => {
    const email = gmail('memory');
    await registerCompany('Memory Co', email);
    expect(sessionOf(await signIn({ sub: 'g-3', email }))).toMatch(/Expires=/);
    expect(sessionOf(await signIn({ sub: 'g-3', email }, { query: '?remember=0' }))).not.toMatch(/Expires=/);
  });

  test('refuses people without a verified Syncora account', async () => {
    expectRefused(await signIn({ sub: 'g-4', email: gmail('stranger') }), 'no_account');
    const email = gmail('squatted');
    await post('/auth/register', { organizationName: 'Trap', name: 'Trap', email, password: PASSWORD }).expect(201);
    expectRefused(await signIn({ sub: 'g-5', email }), 'no_account');
    expect((await User.findOne({ email })).googleId).toBeUndefined();
  });

  test('links other addresses only when Google manages them', async () => {
    const { user } = await registerCompany('Workspace Co');
    expectRefused(await signIn({ sub: 'g-6', email: user.email }), 'use_password');
    expectRefused(await signIn({ sub: 'g-6', email: user.email, hd: 'example.com', email_verified: false }), 'no_account');
    expect((await signIn({ sub: 'g-6', email: user.email, hd: 'example.com' })).headers.location).toBe('/app');
  });

  test('refuses forged, replayed or mismatched answers', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const email = gmail('target');
    await registerCompany('Target Co', email);
    const good = { sub: 'g-7', email };
    expectRefused(await signIn(good, { state: 'guess' }), 'failed');
    expectRefused(await signIn(good, { cookie: 'other=1' }), 'failed');
    expectRefused(await signIn(good, { cookie: 'syncora_google=broken' }), 'failed');
    expectRefused(await signIn(good, { ok: false }), 'failed');
    for (const bad of [{ aud: 'someone-else' }, { iss: 'https://evil.test' }, { nonce: 'old' }, { exp: 1 }]) {
      expectRefused(await signIn({ ...good, ...bad }), 'failed');
    }
    expect((await User.findOne({ email })).googleId).toBeUndefined();
    console.error.mockRestore();
  });

  test('explains a cancelled sign-in', async () => {
    expectRefused(await request(app).get('/api/auth/google/callback?error=access_denied').expect(302), 'cancelled');
  });
});
