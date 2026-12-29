import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listRoutes, MOUNTED_FILES } from '../scripts/routes.js';
import request from 'supertest';
import { SYSTEM_ROLES } from '../src/core/permissions.js';
import { addMember, app, connect, disconnect, registerCompany } from './helpers.js';

/* Checks every route in the API at once, so a new one cannot be added without protection. */
const routes = listRoutes();
const fill = (path) => path.replace(/:\w+/g, '0123456789abcdef01234567');
const call = (route, token) => {
  const req = request(app)[route.method.toLowerCase()](`/api${fill(route.path)}`);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return route.method === 'GET' ? req : req.send({});
};
const nameOf = (r) => `${r.method} ${r.path}`;

beforeAll(connect);
afterAll(disconnect);

test('the list covers every file that defines routes', () => {
  const root = fileURLToPath(new URL('../src/modules/', import.meta.url));
  const files = readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js'));
  const routed = files.filter((f) => /\w+\.(get|post|put|patch|delete)\(\s*'\//.test(readFileSync(root + f, 'utf8')));
  expect(routed.filter((f) => !MOUNTED_FILES.includes(f))).toEqual([]);
  // Every definition is found, whatever its formatting.
  const defined = routed.reduce((sum, f) => sum + [...readFileSync(root + f, 'utf8').matchAll(/(?<![\w.])\w+\.(get|post|put|patch|delete)\(\s*'\//g)].length, 0);
  const shared = [...readFileSync(`${root}hr/requests.js`, 'utf8').matchAll(/router\.(get|post|patch)\(\s*'\//g)].length; // mounted twice
  expect(routes).toHaveLength(defined + shared);
});

test('only the sign-in, invitation and public request pages work signed out', async () => {
  const open = [];
  for (const route of routes) if ((await call(route)).status !== 401) open.push(nameOf(route));
  expect(open.sort()).toEqual([
    'GET /auth/google', 'GET /auth/google/callback', 'POST /auth/forgot-password', 'POST /auth/login', 'POST /auth/register',
    'POST /auth/resend-verification', 'POST /auth/reset-password', 'POST /auth/verify-email', 'POST /enquiries', 'POST /invitations/accept', 'POST /invitations/lookup',
  ]);
});

test('every role is refused exactly where it lacks the permission', async () => {
  const admin = await registerCompany('Sweep');
  const wrong = [];
  const people = [['organization_admin', admin]];
  for (const key of Object.keys(SYSTEM_ROLES).filter((k) => k !== 'organization_admin')) people.push([key, await addMember(admin, key)]);
  for (const [key, person] of people) {
    const held = SYSTEM_ROLES[key].permissions;
    for (const route of routes) {
      if (['public', 'signed-in'].includes(route.access)) continue;
      const allowed =
        route.access !== 'super-admin' &&
        (route.access === 'member' || held.includes(route.access)) &&
        (route.anyOf.length === 0 || route.anyOf.some((p) => held.includes(p)));
      const { status, body } = await call(route, person.accessToken);
      const refused = status === 403 && body.error.code === 'FORBIDDEN';
      if (allowed === refused || status >= 500) wrong.push(`${key}: ${nameOf(route)} gave ${status}`);
    }
  }
  expect(wrong).toEqual([]);
}, 120_000);
