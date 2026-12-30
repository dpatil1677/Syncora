import { afterAll, beforeAll, expect, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { addDays, instantAt, startOfDay, todayIn } from '../src/core/money.js';
import { Payroll } from '../src/models/index.js';
import { addMember, connect, disconnect, registerCompany } from './helpers.js';

const zone = 'Asia/Kolkata';
const today = todayIn(zone);
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};
const list = (who) => ok(who.get('/dashboard/today'));

let admin;
let sales;
let seller;
let pm;
let finance;
let hr;
let worker;
let outsider;
beforeAll(async () => {
  await connect();
  admin = await registerCompany('Today Co');
  sales = await addMember(admin, 'sales_manager');
  seller = await addMember(admin, 'sales_executive');
  pm = await addMember(admin, 'project_manager');
  finance = await addMember(admin, 'finance_manager');
  hr = await addMember(admin, 'hr_manager');
  worker = await addMember(admin, 'employee');
  outsider = await registerCompany('Other Today Co');
});
afterAll(disconnect);

const expense = (who, description) => ok(who.post('/erp/expenses', { description, category: 'travel', amount: 50_000, spentOn: today }), 201);

test('needs a signed-in member, and leaves out parts a role never works in', async () => {
  expect(await list(worker)).toEqual({ date: today, interviews: null, tasks: { total: 0, items: [] }, followUps: null, approvals: null });
  expect(await list(seller)).toMatchObject({ followUps: { total: 0 }, approvals: null });
  expect(await list(finance)).toMatchObject({ followUps: null, approvals: { total: 0 } });
});

test('lists only the caller’s own tasks due by today, until they are done or the project closes', async () => {
  const { customer } = await ok(admin.post('/crm/customers', { name: 'Client' }), 201);
  const { deal } = await ok(admin.post('/crm/deals', { title: 'Job', amount: 100_000, customerId: customer.id }), 201);
  await ok(admin.patch(`/crm/deals/${deal.id}/stage`, { stage: 'won' }));
  const { project } = await ok(pm.post('/erp/projects', { dealId: deal.id, name: 'Website' }), 201);
  const add = async (title, dueDate, who = worker) => (await ok(pm.post('/erp/tasks', { projectId: project.id, title, dueDate, assigneeId: who.user.id }), 201)).task;
  const late = await add('Late', addDays(today, -1));
  await add('Due today', today);
  await add('Tomorrow', addDays(today, 1));
  await add('No date', null);
  await add('Someone else', today, seller);

  const { tasks } = await list(worker);
  expect(tasks.items.map((t) => [t.title, t.overdue, t.project])).toEqual([['Late', true, 'Website'], ['Due today', false, 'Website']]);
  // Running the project does not make its tasks the manager's own.
  expect((await list(pm)).tasks.total).toBe(0);

  await ok(worker.patch(`/erp/tasks/${late.id}/status`, { status: 'done' }));
  expect((await list(worker)).tasks.total).toBe(1);

  for (let i = 0; i < 6; i += 1) await add(`More ${i}`, today);
  const full = (await list(worker)).tasks;
  expect([full.total, full.items.length]).toEqual([7, 6]);

  await ok(pm.patch(`/erp/projects/${project.id}/status`, { status: 'cancelled' }));
  expect((await list(worker)).tasks).toEqual({ total: 0, items: [] });
});

test('lists follow-ups up to the end of the company’s day', async () => {
  const { lead } = await ok(seller.post('/crm/leads', { name: 'Ravi Lead' }), 201);
  const plan = (subject, dueAt, extra) => ok(seller.post('/crm/activities', { type: 'call', subject, dueAt: dueAt && dueAt.toISOString(), leadId: lead.id, ...extra }), 201);
  const midnight = startOfDay(addDays(today, 1), zone);
  const { activity } = await plan('Yesterday', instantAt(addDays(today, -1), '10:00', zone));
  await plan('Last minute', new Date(midnight - 60_000));
  await plan('Tomorrow', midnight);
  await plan('A note', null, { type: 'note' });

  const { followUps } = await list(seller);
  expect(followUps.items.map((a) => [a.subject, a.overdue, a.about.name])).toEqual([['Yesterday', true, 'Ravi Lead'], ['Last minute', false, 'Ravi Lead']]);
  expect(followUps.items[0].about).toMatchObject({ type: 'lead', id: lead.id });
  // A sales manager can open them, but they are not the manager's to do.
  expect((await list(sales)).followUps.total).toBe(0);
  await ok(seller.patch(`/crm/activities/${activity.id}/completion`, { completed: true }));
  expect((await list(seller)).followUps.total).toBe(1);
});

test('lists each request only for people who can decide it', async () => {
  const kinds = async (who) => (await list(who)).approvals?.items.map((a) => a.kind) ?? null;
  const hire = (client, name, managerId = null) => ok(admin.post('/hr/employees', { name, designation: 'Designer', joinedOn: '2020-01-01', email: client.user.email, managerId }), 201);
  const { employee: lead } = await hire(pm, 'Lata Lead');
  await hire(hr, 'Hema HR');
  await hire(worker, 'Wasim Worker', lead.id);
  // Someone with reports gains approvals, although the role has none.
  expect(await kinds(pm)).toEqual([]);

  let day = addDays(today, 14);
  while (new Date(day).getUTCDay() !== 1) day = addDays(day, 1);
  const leave = { type: 'annual', from: day, to: day, reason: 'Private reason' };
  const { request } = await ok(worker.post('/hr/leaves', leave), 201);
  expect((await list(pm)).approvals).toEqual({ total: 1, items: [{ id: request.id, since: expect.any(String), kind: 'leave', person: 'Wasim Worker', from: day, to: day, halfDay: false }] });
  expect(await kinds(hr)).toEqual(['leave']);
  expect(await kinds(worker)).toBeNull();
  await ok(hr.patch(`/hr/leaves/${request.id}/decision`, { status: 'approved' }));
  expect(await kinds(pm)).toEqual([]);

  // Your own request waits for someone else.
  await ok(hr.post('/hr/leaves', leave), 201);
  expect(await kinds(hr)).toEqual([]);

  await expense(finance, 'Own cost');
  expect(await kinds(finance)).toEqual([]);
  expect((await ok(finance.get('/dashboard'))).costs.expensesToApprove).toBe(0);
  await expense(pm, 'Train');
  expect((await list(finance)).approvals.items).toEqual([expect.objectContaining({ kind: 'expense', description: 'Train', amount: 50_000, currency: 'INR' })]);

  await runInTenant(admin.organization.id, () => Payroll.create([{ period: '2025-02', currency: 'INR', status: 'submitted', submittedById: admin.user.id }]));
  expect(await kinds(finance)).toEqual(['expense', 'payroll']);
  // The administrator submitted this payroll, so finance has to approve it.
  expect(await kinds(admin)).toEqual(['leave', 'expense', 'expense']);
});

test('lists the interviewer’s own interviews of today, and earlier ones without a result', async () => {
  const { job } = await ok(hr.post('/hr/jobs', { title: 'Designer', openings: 1 }), 201);
  const schedule = async (name, date, time, who = seller) => {
    const { candidate } = await ok(hr.post('/hr/candidates', { jobId: job.id, name, email: `${name.toLowerCase()}@candidates.example` }), 201);
    await ok(hr.post(`/hr/candidates/${candidate.id}/interviews`, { date, time, place: 'Room 2', interviewerId: who.user.id }), 201);
  };
  await schedule('Tomorrow', addDays(today, 1), '00:00');
  expect((await list(seller)).interviews).toBeNull();
  await schedule('Late', today, '23:59');
  await schedule('Early', today, '00:00');
  await schedule('Forgotten', addDays(today, -1), '23:59');
  await schedule('Other', today, '12:00', worker);

  const { interviews } = await list(seller);
  expect(interviews.items.map((i) => [i.candidate.name, i.overdue])).toEqual([['Forgotten', true], ['Early', false], ['Late', false]]);
  // Only what the interviewer needs.
  expect(interviews.items[0]).toEqual({ id: expect.any(String), at: expect.any(String), place: 'Room 2', candidate: { name: 'Forgotten', resumeUrl: expect.any(String) }, job: 'Designer', overdue: true });
  expect((await list(worker)).interviews.items.map((i) => i.candidate.name)).toEqual(['Other']);
  // Arranging interviews does not make them the recruiter's own.
  expect((await list(hr)).interviews).toBeNull();

  await ok(seller.patch(`/hr/interviews/${interviews.items[0].id}`, { status: 'no_show' }));
  expect((await list(seller)).interviews.total).toBe(2);
});

test('the only approver sees their own expense, and other companies see nothing of it', async () => {
  await expense(outsider, 'Solo cost');
  const { approvals, tasks } = await list(outsider);
  expect(approvals.items.map((a) => a.description)).toEqual(['Solo cost']);
  expect(tasks.total).toBe(0);
  expect((await ok(outsider.get('/dashboard'))).costs.expensesToApprove).toBe(1);
});
