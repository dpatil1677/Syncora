// Lists every API route with the permissions it checks, read from the source.
// `npm run docs:api` writes docs/enterprise-audit/API_DOCUMENTATION.md, and the tests sweep the same list.
import { ALL_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES } from '../src/core/permissions.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

/** file, router variable, address, access every route in it needs. 'signed-in' means any user, 'member' any member. */
const MOUNTS = [
  ['auth/routes.js', 'router', '/auth', 'public'],
  ['invitations/routes.js', 'router', '/invitations', 'public'],
  ['enquiries/routes.js', 'router', '/enquiries', 'public'],
  ['organizations/routes.js', 'router', '/organizations', 'signed-in'],
  ['platform/routes.js', 'router', '/platform', 'super-admin'],
  ['dashboard/routes.js', 'router', '/dashboard', 'member'],
  ['search/routes.js', 'router', '/search', 'member'],
  ['members/routes.js', 'router', '/members', 'member'],
  ['roles/routes.js', 'router', '/roles', 'member'],
  ['departments/routes.js', 'router', '/departments', 'member'],
  ['notifications/routes.js', 'router', '/notifications', 'member'],
  ['audit/routes.js', 'router', '/audit-logs', 'audit.read'],
  ['crm/index.js', 'router', '/crm', 'crm.read'],
  ['crm/leads.js', 'router', '/crm/leads', 'crm.read'],
  ['crm/lead-import.js', 'router', '/crm/leads/import', 'crm.read'],
  ['crm/customers.js', 'customers', '/crm/customers', 'crm.read'],
  ['crm/customers.js', 'contacts', '/crm/contacts', 'crm.read'],
  ['crm/deals.js', 'router', '/crm/deals', 'crm.read'],
  ['crm/activities.js', 'router', '/crm/activities', 'crm.read'],
  ['crm/quotations.js', 'router', '/crm/quotations', 'crm.read'],
  ['crm/tickets.js', 'router', '/crm/tickets', 'crm.read'],
  ['crm/reports.js', 'router', '/crm/reports', 'crm.read'],
  ['erp/index.js', 'router', '/erp', 'member'],
  ['erp/projects.js', 'projects', '/erp/projects', 'member'],
  ['erp/projects.js', 'milestones', '/erp/milestones', 'member'],
  ['erp/tasks.js', 'tasks', '/erp/tasks', 'member'],
  ['erp/invoices.js', 'router', '/erp/invoices', 'member'],
  ['erp/payments.js', 'router', '/erp/payments', 'member'],
  ['erp/expenses.js', 'router', '/erp/expenses', 'member'],
  ['erp/reports.js', 'router', '/erp/reports', 'member'],
  ['hr/index.js', 'router', '/hr', 'member'],
  ['hr/employees.js', 'router', '/hr/employees', 'hr.manage'],
  ['hr/attendance.js', 'router', '/hr/attendance', 'member'],
  ['hr/requests.js', 'router', '/hr/leaves', 'member'],
  ['hr/requests.js', 'router', '/hr/corrections', 'member'],
  ['hr/balances.js', 'router', '/hr/balances', 'member'],
  ['hr/holidays.js', 'router', '/hr/holidays', 'member'],
  ['hr/leave-policy.js', 'router', '/hr/leave-policy', 'hr.manage'],
  ['hr/salaries.js', 'router', '/hr/salaries', 'hr.salary'],
  ['hr/payroll.js', 'router', '/hr/payroll', 'member'],
  ['hr/payslips.js', 'router', '/hr/payslips', 'member'],
  ['hr/jobs.js', 'router', '/hr/jobs', 'hr.recruit'],
  ['hr/candidates.js', 'router', '/hr/candidates', 'hr.recruit'],
  ['hr/interviews.js', 'router', '/hr/interviews', 'member'],
  ['hr/offers.js', 'router', '/hr/offers', 'hr.recruit'],
];
export const MOUNTED_FILES = [...new Set(MOUNTS.map(([file]) => file))];

const names = (args) => [...args.matchAll(/'([^']+)'/g)].map((m) => m[1]);

export function listRoutes() {
  return MOUNTS.flatMap(([file, variable, base, access]) => {
    const source = readFileSync(at(`../src/modules/${file}`), 'utf8');
    // For example `const read = can('erp.billing', 'erp.projects')`.
    const aliases = new Map([...source.matchAll(/const (\w+) = can\(([^)]*)\)/g)].map((m) => [m[1], names(m[2])]));
    // Routes after `router.use(authenticate...)` in a public file need a signed-in user.
    const guard = source.search(/router\.use\(authenticate/);
    const guardPermission = guard >= 0 ? names(/can\(([^)]*)\)/.exec(source.slice(guard, source.indexOf(';', guard)))?.[1] ?? '') : [];
    const starts = [...source.matchAll(new RegExp(`(?<![\\w.])${variable}\\.(get|post|put|patch|delete)\\(\\s*'([^']*)',`, 'g'))];
    return starts.map((m, i) => {
      // What stands between the address and the handler.
      const rest = source.slice(m.index + m[0].length, starts[i + 1]?.index ?? source.length);
      const head = rest.slice(0, rest.search(/async \(|\(_?req, res\)|change\(/));
      const own = [...head.matchAll(/(?<![\w.])can\(([^)]*)\)/g)].flatMap((c) => names(c[1]));
      for (const [alias, permissions] of aliases) if (new RegExp(`(^|[\\s,])${alias},`).test(head)) own.push(...permissions);
      const guarded = access === 'public' && guard >= 0 && m.index > guard;
      return {
        method: m[1].toUpperCase(),
        path: `${base}${m[2] === '/' ? '' : m[2]}`,
        access: guarded ? (guardPermission[0] ?? 'signed-in') : access,
        // One of these is enough, in addition to `access`.
        anyOf: own,
        file: `server/src/modules/${file}`,
      };
    });
  });
}

const ACCESS = { public: 'Anyone', 'signed-in': 'Signed in', 'super-admin': 'Platform super admin', member: 'Active member' };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const routes = listRoutes();
  const sections = Map.groupBy(routes, (r) => r.path.split('/').slice(1, ['crm', 'erp', 'hr'].includes(r.path.split('/')[1]) ? 3 : 2).join('/'));
  const lines = [
    '# API documentation',
    '',
    `Generated from the source by \`npm run docs:api -w server\`. ${routes.length} routes. Do not edit by hand.`,
    '',
    '## Conventions',
    '',
    '- **Address:** every path below starts with `/api`. `GET /api/health` answers 200 while the database is connected, and 503 otherwise.',
    '- **Sign-in:** send `Authorization: Bearer <access token>`. The token lasts 15 minutes. `POST /auth/refresh` renews it from an httpOnly cookie.',
    '- **Organization:** taken from the signed token and checked against a live membership. There is no way to pass an organization ID.',
    '- **Permission:** where several are listed, any one is enough. Records out of reach answer 404, the same as missing ones.',
    '- **Money:** whole minor units (paise, cents) next to a currency code. Dates are `YYYY-MM-DD`, and moments are ISO 8601.',
    '- **Lists:** take `page` and `limit` (at most 100) and answer `{ page, limit, total, items }`. Lists marked CSV also take `format=csv`, which needs `data.export`.',
    '- **Errors:** `{ "error": { "code", "message", "details" } }`. `details` lists `{ field, message }` for invalid input. A 500 also carries `requestId`, which finds the matching log line.',
    '- **Limits:** 300 requests a minute per person (per address when signed out). Sign-in, registration and email sending have lower limits. A blocked request answers 429.',
    '',
  ];
  for (const [name, list] of sections) {
    lines.push(`## ${name}`, '', '| Method | Path | Who | Permission |', '|---|---|---|---|');
    for (const r of list) {
      const needed = [...new Set([...(ACCESS[r.access] ? [] : [r.access]), ...(r.anyOf.length ? [r.anyOf.map((p) => `\`${p}\``).join(' or ')] : [])])];
      lines.push(`| ${r.method} | \`${r.path}\` | ${ACCESS[r.access] ?? 'Active member'} | ${needed.map((n) => (n.startsWith('`') ? n : `\`${n}\``)).join(' and ')} |`);
    }
    lines.push('');
  }
  writeFileSync(at('../../docs/enterprise-audit/API_DOCUMENTATION.md'), lines.join('\n'));
  const roles = Object.values(SYSTEM_ROLES);
  const matrix = [
    '# Roles and permissions',
    '',
    `Generated from \`server/src/core/permissions.js\` by \`npm run docs:api -w server\`. ${ALL_PERMISSIONS.length} permissions, ${roles.length} built-in roles. Do not edit by hand.`,
    '',
    `| Permission | Allows | ${roles.map((r) => r.name).join(' | ')} |`,
    `|---|---|${roles.map(() => ':-:').join('|')}|`,
    ...ALL_PERMISSIONS.map((p) => `| \`${p}\` | ${PERMISSIONS[p].label} | ${roles.map((r) => (r.permissions.includes(p) ? 'Yes' : '–')).join(' | ')} |`),
    '',
    '- **Custom roles** hold any set of these. Nobody can grant a permission they do not have.',
    '- **Reach:** a permission opens the pages. Within them, people without the wider permission (`crm.all`, `erp.projects.all`, `hr.manage`) see only records that are theirs. Anything else answers 404.',
    '- **Separation of duties:** nobody approves their own expense, leave or payroll, or sets their own salary, unless no one else can.',
    '- **Platform super admin** is separate from every organization role. It lists organizations and can suspend or reactivate them, and cannot open their records.',
    '- **Proof:** `tests/route-sweep.test.js` calls every route signed out and as each role, and fails if a new route is left unguarded.',
    '',
  ];
  writeFileSync(at('../../docs/enterprise-audit/ROLE_PERMISSION_MATRIX.md'), matrix.join('\n'));
  console.log(`Documented ${routes.length} routes and ${roles.length} roles.`);
}
