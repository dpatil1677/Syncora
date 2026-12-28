// Measures speed under load, then takes the database away and brings it back. Uses its own temporary
// database and API process, so it never touches real data. Usage: npm run ops-check -w server
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_PORT = 4198;
const DB_PORT = 27098;
const base = `http://127.0.0.1:${API_PORT}/api`;

if (process.argv[2] === 'serve') {
  const { connectDatabase } = await import('../src/core/db.js');
  const { createApp } = await import('../src/app.js');
  await connectDatabase();
  createApp({ rateLimiting: false }).listen(API_PORT, '127.0.0.1', () => process.send('ready'));
  process.on('message', () => process.send(process.memoryUsage().rss));
} else {
  const { MongoMemoryReplSet, MongoMemoryServer } = await import('mongodb-memory-server');
  const folder = mkdtempSync(join(tmpdir(), 'syncora-ops-'));
  const openDatabase = () =>
    MongoMemoryReplSet.create({ replSet: { name: 'ops', count: 1, storageEngine: 'wiredTiger', ip: '127.0.0.1' }, instanceOpts: [{ port: DB_PORT, dbPath: folder, storageEngine: 'wiredTiger' }] });
  let database = await openDatabase();
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: `mongodb://127.0.0.1:${DB_PORT}/ops?replicaSet=ops`, JWT_SECRET: randomBytes(48).toString('hex'), APP_URL: 'http://localhost', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', BCRYPT_ROUNDS: '12' });
  const mongoose = (await import('mongoose')).default;
  const { connectDatabase, inTransaction } = await import('../src/core/db.js');
  const { runInTenant } = await import('../src/core/context.js');
  const { hashPassword } = await import('../src/core/tokens.js');
  const m = await import('../src/models/index.js');
  const { createOrganization } = await import('../src/modules/organizations/service.js');
  await connectDatabase();

  /* ---------- Data ---------- */
  const passwordHash = await hashPassword('load-test-password');
  const inserted = async (Model, count, make) => {
    const out = [];
    for (let i = 0; i < count; i += 2000) out.push(...(await Model.insertMany(Array.from({ length: Math.min(2000, count - i) }, (_, j) => make(i + j)), { ordered: false })));
    return out;
  };
  const company = async (n, size) => {
    const [admin] = await m.User.create([{ name: `Admin ${n}`, email: `admin${n}@load.example`, passwordHash, emailVerifiedAt: new Date() }]);
    const organization = await inTransaction(() => createOrganization({ name: `Company ${n}`, userId: admin._id, status: 'active' }));
    await runInTenant(organization._id, async () => {
      const role = await m.Role.findOne({ systemKey: 'sales_executive' });
      const users = await inserted(m.User, size.people, (i) => ({ name: `Person ${i}`, email: `p${n}-${i}@load.example`, passwordHash, emailVerifiedAt: new Date() }));
      await inserted(m.Membership, users.length, (i) => ({ userId: users[i]._id, roleId: role._id }));
      const owner = (i) => (users.length ? users[i % users.length] : admin)._id;
      await inserted(m.Lead, size.leads, (i) => ({ name: `Lead ${i}`, company: `Firm ${i % 997}`, email: `lead${i}@x.example`, phone: `+9198${String(i).padStart(8, '0')}`, source: 'Website', status: ['new', 'contacted', 'qualified'][i % 3], currency: 'INR', ownerId: owner(i) }));
      const customers = await inserted(m.Customer, size.leads / 10, (i) => ({ name: `Customer ${i}`, email: `c${i}@x.example`, ownerId: owner(i) }));
      await inserted(m.Deal, size.leads / 5, (i) => ({ title: `Deal ${i}`, amount: 100_000 + i, currency: 'INR', customerId: customers[i % customers.length]._id, ownerId: owner(i), stage: ['qualification', 'proposal', 'won', 'lost'][i % 4], probability: 20, ...(i % 4 > 1 && { closedAt: new Date(Date.now() - (i % 200) * 86_400_000) }) }));
    });
  };
  const started = Date.now();
  await company(0, { people: 30, leads: 20_000 });
  for (let n = 1; n <= 30; n += 1) await company(n, { people: 0, leads: 300 });
  console.log(`Data ready in ${Math.round((Date.now() - started) / 1000)} s: 31 companies, ${await runCount(m.Lead)} leads, ${await runCount(m.Deal)} deals.`);
  async function runCount(Model) {
    const { runUnscoped } = await import('../src/core/context.js');
    return runUnscoped(() => Model.countDocuments());
  }

  const child = fork(fileURLToPath(import.meta.url), ['serve']);
  process.once('exit', () => child.kill());
  await new Promise((resolve) => child.once('message', resolve));
  const machine = `${cpus()[0].model}, ${cpus().length} cores, ${Math.round(totalmem() / 2 ** 30)} GB, Node ${process.version}, MongoDB ${(await mongoose.connection.db.admin().serverInfo()).version}`;
  console.log(`Machine: ${machine}. Load generator, API and database share it.`);

  /* ---------- Load ---------- */
  const signIn = async (email) => (await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'load-test-password' }) })).json()).accessToken;
  const loginStart = performance.now();
  const people = [];
  for (let i = 0; i < 30; i += 5) people.push(...(await Promise.all(Array.from({ length: 5 }, (_, j) => signIn(`p0-${i + j}@load.example`)))));
  console.log(`30 sign-ins, 5 at a time: ${Math.round(performance.now() - loginStart)} ms in all.`);
  const [admin, ...small] = await Promise.all([0, 1, 2, 3, 4].map((n) => signIn(`admin${n}@load.example`)));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  const get = (path, tokens) => () => fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${pick(tokens)}` } });
  const scenarios = {
    'Health': get('/health', people),
    'Lead list, sales person': get('/crm/leads', people),
    'Lead list, small company': get('/crm/leads', small),
    'Lead list, admin, 20,000 leads': get('/crm/leads', [admin]),
    'Lead search, admin, 20,000 leads': () => get(`/crm/leads?q=lead%20${Math.floor(Math.random() * 20_000)}`, [admin])(),
    'Search everything, admin': () => get(`/search?q=firm%20${Math.floor(Math.random() * 997)}`, [admin])(),
    'Deal board, admin': get('/crm/deals', [admin]),
    'Sales report, admin': get('/crm/reports/sales?from=2026-07-01&to=2026-12-31', [admin]),
    'Dashboard, sales person': get('/dashboard', people),
    'Add a lead': () => fetch(`${base}/crm/leads`, { method: 'POST', headers: { Authorization: `Bearer ${pick(people)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'New lead' }) }),
  };
  const measure = async (name, run, { workers = 20, ms = 2500 } = {}) => {
    const times = [];
    let failed = 0;
    const until = performance.now() + ms;
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (performance.now() < until) {
          const t = performance.now();
          const res = await run().catch(() => null);
          await res?.arrayBuffer();
          times.push(performance.now() - t);
          if (!res?.ok) failed += 1;
        }
      }),
    );
    times.sort((a, b) => a - b);
    const at = (p) => Math.round(times[Math.floor(times.length * p)]);
    return { name, 'per second': Math.round(times.length / (ms / 1000)), 'median ms': at(0.5), 'p95 ms': at(0.95), 'p99 ms': at(0.99), failed };
  };
  const rows = [];
  for (const [name, run] of Object.entries(scenarios)) rows.push(await measure(name, run));
  const mix = Object.values(scenarios).slice(1);
  rows.push(await measure('Mixed, 50 at once', () => pick(mix)(), { workers: 50, ms: 6000 }));
  console.table(rows);
  child.send('memory');
  console.log(`API memory: ${Math.round((await new Promise((resolve) => child.once('message', resolve))) / 2 ** 20)} MB`);

  /* ---------- Losing the database ---------- */
  const before = await runCount(m.Lead);
  await mongoose.disconnect();
  await database.stop({ doCleanup: false });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const t = performance.now();
  const down = await get('/crm/leads', people)();
  const waited = Math.round(performance.now() - t);
  console.log(`Database stopped: health ${(await get('/health', people)()).status}, a request answered ${down.status} after ${waited} ms: ${await down.text()}`);
  // The same files, already a replica set, so only the server has to start.
  database = await MongoMemoryServer.create({ instance: { port: DB_PORT, ip: '127.0.0.1', dbPath: folder, replSet: 'ops', storageEngine: 'wiredTiger' } });
  const back = performance.now();
  let status = 0;
  while (status !== 200 && performance.now() - back < 30_000) {
    status = (await get('/crm/leads', people)()).status;
    if (status !== 200) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await connectDatabase();
  console.log(`Database back: requests work again after ${Math.round(performance.now() - back)} ms without restarting the API. Leads before ${before}, after ${await runCount(m.Lead)}.`);
  process.exitCode = rows.some((r) => r.failed) || status !== 200 ? 1 : 0;

  child.kill();
  await mongoose.disconnect();
  await database.stop({ doCleanup: false });
  rmSync(folder, { recursive: true, force: true });
}
