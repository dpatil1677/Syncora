import { describe, expect, test } from '@jest/globals';
import { readEnv } from '../src/config/env.js';
import { keepsMailLocally, smtpOptions } from '../src/core/mailer.js';

const good = {
  NODE_ENV: 'production',
  MONGODB_URI: 'mongodb+srv://user:pass@cluster0.abcde.mongodb.net/syncora?retryWrites=true',
  JWT_SECRET: 'x'.repeat(44),
  APP_URL: 'https://app.syncora.test/',
  SMTP_URL: 'smtps://user:pass@smtp.syncora.test:465',
  MAIL_FROM: 'Syncora <hello@syncora.test>',
};
const problem = (extra) => {
  try {
    readEnv({ ...good, ...extra });
    return '';
  } catch (err) {
    return err.message;
  }
};

describe('production settings', () => {
  test('accept a complete set', () => {
    expect(readEnv(good)).toMatchObject({ APP_URL: 'https://app.syncora.test', PORT: 4000 });
  });

  test.each([
    ['SMTP_URL', ''],
    ['SMTP_URL', 'smtp.syncora.test'],
    ['MAIL_FROM', undefined],
    ['MAIL_FROM', ''],
    ['APP_URL', 'http://app.syncora.test'],
    ['JWT_SECRET', 'short'],
    ['MONGODB_URI', 'mongodb+srv://user:pass@cluster0.abcde.mongodb.net/?retryWrites=true'],
    ['MONGODB_URI', 'mongodb+srv://user:pass@cluster0.abcde.mongodb.net'],
    ['BCRYPT_ROUNDS', '8'],
  ])('refuse %s=%s', (key, value) => {
    expect(problem({ [key]: value })).toContain(`${key}:`);
  });

  test('staging and production cannot share a database', () => {
    const staging = 'mongodb+srv://user:pass@cluster0.abcde.mongodb.net/syncora_staging?retryWrites=true';
    expect(problem({ APP_STAGE: 'staging', MONGODB_URI: staging })).toBe('');
    expect(problem({ APP_STAGE: 'staging' })).toContain('MONGODB_URI:');
    expect(problem({ MONGODB_URI: staging })).toContain('MONGODB_URI:');
    expect(problem({ APP_STAGE: 'stagin' })).toContain('APP_STAGE:');
  });

  test('never print a secret', () => {
    const secrets = { JWT_SECRET: 'tooshort1', SMTP_URL: 'http://me:hunter2@host', MONGODB_URI: 'mongodb://me:hunter3@host' };
    expect(problem(secrets)).not.toMatch(/tooshort1|hunter/);
  });

  test('use the address Render provides until there is another', () => {
    const RENDER_EXTERNAL_URL = 'https://syncora.onrender.com';
    expect(readEnv({ ...good, APP_URL: '', RENDER_EXTERNAL_URL }).APP_URL).toBe(RENDER_EXTERNAL_URL);
    expect(readEnv({ ...good, RENDER_EXTERNAL_URL }).APP_URL).toBe('https://app.syncora.test');
  });
});

test('emails are readable on screen only in local development without a mail server', () => {
  const local = { NODE_ENV: 'development', SMTP_URL: '', APP_URL: 'http://localhost:5173' };
  expect(keepsMailLocally(local)).toBe(true);
  for (const change of [{ NODE_ENV: 'production' }, { NODE_ENV: 'test' }, { SMTP_URL: 'smtps://mail.test' }, { APP_URL: 'https://app.syncora.test' }]) {
    expect(keepsMailLocally({ ...local, ...change })).toBe(false);
  }
});

test('email settings decode the password and insist on encryption', () => {
  expect(smtpOptions('smtp://me%40x.test:p%2Fw%3A1@mail.test:2525', true)).toMatchObject({
    host: 'mail.test', port: 2525, secure: false, requireTLS: true, auth: { user: 'me@x.test', pass: 'p/w:1' },
  });
  expect(smtpOptions('smtps://mail.test', true)).toMatchObject({ port: 465, secure: true, requireTLS: false });
  expect(smtpOptions('smtps://mail.test', true)).not.toHaveProperty('auth');
});
