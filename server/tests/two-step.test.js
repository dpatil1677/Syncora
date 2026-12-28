import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { codeFor, matchingStep, seal, stepAt, toBase32, unseal } from '../src/core/totp.js';
import { User } from '../src/models/index.js';
import { addMember, connect, disconnect, lastMail, login, PASSWORD, post, registerCompany, roleId } from './helpers.js';

beforeAll(connect);
afterAll(disconnect);

const secretOf = async (email) => unseal((await User.findOne({ email }).select('+twoStep.secret +twoStep.pendingSecret').then((u) => u.twoStep.pendingSecret ?? u.twoStep.secret)));
const enter = (email, code, password = PASSWORD) => post('/auth/login', { email, password, code });
/** Turns it on and returns the recovery codes. The code used is one step old, so the current one is still free. */
async function turnOn(person) {
  await person.post('/auth/two-step/setup', { password: PASSWORD }).expect(200);
  const secret = await secretOf(person.user.email);
  const { recoveryCodes } = (await person.post('/auth/two-step/enable', { code: codeFor(secret, stepAt() - 1) }).expect(200)).body;
  return { secret, recoveryCodes };
}

test('codes match the published RFC 6238 examples', () => {
  const secret = Buffer.from('12345678901234567890');
  const at = (seconds) => codeFor(secret, Math.floor(seconds / 30));
  expect([59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000].map(at)).toEqual(['287082', '081804', '050471', '005924', '279037', '353130']);
  expect(toBase32(secret)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  expect(matchingStep(secret, codeFor(secret, 100), 103 * 30_000)).toBeNull();
  const sealed = seal(secret);
  expect(unseal(sealed)).toEqual(secret);
  expect(unseal(`${sealed.slice(0, -4)}AAAA`)).toBeNull();
});

describe('two-step verification', () => {
  test('needs the password to start and a working code to finish', async () => {
    const admin = await registerCompany('Setup');
    await admin.post('/auth/two-step/setup', { password: 'wrong-password' }).expect(400);
    const { body } = await admin.post('/auth/two-step/setup', { password: PASSWORD }).expect(200);
    expect(body.uri).toContain(`secret=${body.secret}`);
    await admin.post('/auth/two-step/enable', { code: '000000' }).expect(400);
    // Unfinished setup changes nothing.
    expect((await login(admin.user.email).expect(200)).body.accessToken).toBeTruthy();
  });

  test('asks for a code at sign-in, once each, and never gives a session without one', async () => {
    const admin = await registerCompany('Codes');
    const { email } = admin.user;
    const { secret, recoveryCodes } = await turnOn(admin);
    expect(lastMail(email).subject).toBe('Two-step verification is on');
    const first = await login(email).expect(200);
    expect(first.body).toEqual({ secondStep: true });
    expect(first.headers['set-cookie']).toBeUndefined();

    const code = codeFor(secret, stepAt());
    expect((await enter(email, code).expect(200)).body.user.twoStep).toBe(true);
    await enter(email, code).expect(401);
    await enter(email, codeFor(secret, stepAt() + 1), 'wrong-password').expect(401);

    expect(recoveryCodes).toHaveLength(10);
    await enter(email, recoveryCodes[0].toUpperCase()).expect(200);
    await enter(email, recoveryCodes[0]).expect(401);
    const stored = JSON.stringify(await User.findOne({ email }).select('+twoStep.secret +twoStep.recoveryHashes').lean());
    expect(stored).not.toContain(recoveryCodes[1]);
    expect(stored).not.toContain(toBase32(secret));
  });

  test('stops guessing after ten wrong codes, even with the right one', async () => {
    const admin = await registerCompany('Guess');
    const { recoveryCodes } = await turnOn(admin);
    const tries = await Promise.all(Array.from({ length: 14 }, () => enter(admin.user.email, '000000')));
    expect(tries.filter((r) => r.status === 429).length).toBe(4);
    await enter(admin.user.email, recoveryCodes[0]).expect(429);
    await User.updateOne({ email: admin.user.email }, { 'twoStep.failedSince': new Date(Date.now() - 16 * 60_000) });
    await enter(admin.user.email, recoveryCodes[0]).expect(200);
  });

  test('also guards invitations, and is switched off only with both steps', async () => {
    const host = await registerCompany('Host');
    const guest = await registerCompany('Guest');
    const { recoveryCodes } = await turnOn(guest);
    await host.post('/invitations', { email: guest.user.email, roleId: await roleId(host, 'employee') }).expect(201);
    const accept = { token: lastMail(guest.user.email).token, password: PASSWORD };
    expect((await post('/invitations/accept', accept).expect(200)).body).toEqual({ secondStep: true });
    await post('/invitations/accept', { ...accept, code: recoveryCodes[0] }).expect(201);

    await guest.post('/auth/two-step/disable', { password: PASSWORD, code: '000000' }).expect(401);
    await guest.post('/auth/two-step/disable', { password: 'wrong-password', code: recoveryCodes[1] }).expect(400);
    await guest.post('/auth/two-step/disable', { password: PASSWORD, code: recoveryCodes[1] }).expect(200);
    expect((await login(guest.user.email).expect(200)).body.user.twoStep).toBe(false);
  });

  test('a workspace can require it, starting with the administrator', async () => {
    const admin = await registerCompany('Strict');
    const member = await addMember(admin, 'employee');
    const { organization } = (await admin.get('/organizations/current')).body;
    const { name, contact, logoUrl, settings } = organization;
    const change = (requireTwoStep) => admin.put('/organizations/current', { name, contact, logoUrl, settings: { ...settings, requireTwoStep } });
    expect((await change(true)).body.error.code).toBe('TWO_STEP_FIRST');
    await turnOn(admin);
    await change(true).expect(200);
    expect((await member.get('/dashboard')).body.error.code).toBe('TWO_STEP_REQUIRED');
    await admin.get('/dashboard').expect(200);
    await turnOn(member);
    await member.get('/dashboard').expect(200);
    // An older client that does not know the setting leaves it alone.
    await admin.put('/organizations/current', { name, contact, logoUrl, settings: { timezone: settings.timezone, currency: settings.currency, workingDays: settings.workingDays } }).expect(200);
    expect((await admin.get('/organizations/current')).body.organization.settings.requireTwoStep).toBe(true);
  });
});
