// Checks a running site from the outside. It creates and changes nothing.
// Usage: npm run smoke -w server -- https://your-address [--stage staging]
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { stage: { type: 'string', default: '' } } });
let base;
try {
  base = new URL(positionals[0]).origin;
} catch {
  console.error('Give the address of the site, for example https://syncora-staging.onrender.com');
  process.exit(1);
}
const local = ['localhost', '127.0.0.1'].includes(new URL(base).hostname);
const get = (path, options) => fetch(`${base}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(15_000), ...options });
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};
let failed = 0;
const step = async (name, fn) => {
  try {
    console.log(`ok      ${name}: ${await fn()}`);
  } catch (err) {
    failed += 1;
    console.error(`FAILED  ${name}: ${err.cause?.message ?? err.message}`);
  }
};

await step('Health', async () => {
  const res = await get('/api/health');
  expect(res.status === 200, `answered ${res.status}`);
  return 'the API and its database are up';
});
await step('HTTPS', async () => {
  if (local) return 'skipped on this computer';
  expect(base.startsWith('https:'), 'the address must start with https');
  const res = await fetch(base.replace('https:', 'http:'), { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  expect(res.status >= 300 && res.status < 400 && res.headers.get('location')?.startsWith('https:'), 'http does not redirect to https');
  return 'http redirects to https';
});
let html = '';
await step('Web app', async () => {
  const res = await get('/app/crm/leads');
  html = await res.text();
  expect(res.status === 200 && html.includes('id="root"'), `a page address answered ${res.status} without the web app`);
  const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  expect(script, 'the page has no script');
  const asset = await get(script);
  expect(asset.status === 200 && /javascript/.test(asset.headers.get('content-type')), 'the script does not load');
  expect((await get('/assets/missing.js')).status === 404, 'a missing file should answer 404');
  return 'pages and scripts load';
});
await step('Protection headers', async () => {
  const { headers } = await get('/');
  expect(/default-src 'self'/.test(headers.get('content-security-policy')), 'no content policy');
  expect(headers.get('x-content-type-options') === 'nosniff', 'no nosniff header');
  expect(/max-age=\d{7}/.test(headers.get('strict-transport-security')), 'no strict transport security');
  expect(!headers.has('x-powered-by'), 'the server software is announced');
  return 'present';
});
await step('Access', async () => {
  for (const path of ['/crm/leads', '/erp/invoices', '/hr/employees', '/hr/payroll', '/audit-logs', '/platform/organizations']) {
    const { status } = await get(`/api${path}`);
    expect(status === 401, `${path} answered ${status} without signing in`);
  }
  return 'data needs a sign-in';
});
await step('Other sites', async () => {
  const res = await get('/api/auth/login', { method: 'POST', headers: { Origin: 'https://other-site.invalid', 'Content-Type': 'application/json' }, body: '{}' });
  expect(res.status === 403, `a request from another site answered ${res.status}`);
  expect(res.headers.get('access-control-allow-origin') !== 'https://other-site.invalid', 'other sites may read answers');
  return 'refused';
});
await step('Own address', async () => {
  if (local) return 'skipped on this computer';
  // Empty details are refused as invalid. BAD_ORIGIN means APP_URL is a different address.
  const res = await get('/api/auth/login', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: '{}' });
  expect(res.status === 400 || res.status === 422, `sign-in from this address answered ${res.status}. Check APP_URL.`);
  return 'APP_URL matches';
});
await step('Stage', async () => {
  const marked = html.match(/data-stage="([^"]+)"/)?.[1] ?? '';
  expect(marked === values.stage, `the site says "${marked || 'production'}", expected "${values.stage || 'production'}"`);
  const hidden = /noindex/.test((await get('/')).headers.get('x-robots-tag'));
  expect(hidden === (values.stage === 'staging'), hidden ? 'the real site is hidden from search engines' : 'staging is not hidden from search engines');
  return marked || 'production';
});
await step('Speed', async () => {
  const times = [];
  for (let i = 0; i < 10; i += 1) {
    const start = performance.now();
    await (await get('/api/health')).arrayBuffer();
    times.push(performance.now() - start);
  }
  return `${Math.round(times.sort((a, b) => a - b)[5])} ms for a typical answer from here`;
});
console.log(failed ? `\n${failed} of 9 checks failed.` : '\nAll 9 checks passed.');
process.exitCode = failed ? 1 : 0;
