import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { addDays, todayIn } from '../src/core/money.js';
import { Expense, Invoice, Payment } from '../src/models/index.js';
import { addMember, connect, disconnect, registerCompany } from './helpers.js';

let admin;
let pm;
let otherPm;
let finance;
let staff;
let outsider;
beforeAll(async () => {
  await connect();
  admin = await registerCompany('Finance Co');
  pm = await addMember(admin, 'project_manager');
  otherPm = await addMember(admin, 'project_manager');
  finance = await addMember(admin, 'finance_manager');
  staff = await addMember(admin, 'employee');
  outsider = await registerCompany('Other Finance Co');
});
afterAll(disconnect);

const today = todayIn('Asia/Kolkata');
const code = (res) => res.body.error?.code;
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};
let n = 0;
async function newProject() {
  n += 1;
  const { customer } = await ok(admin.post('/crm/customers', { name: `Client ${n}` }), 201);
  const { deal } = await ok(admin.post('/crm/deals', { title: `Job ${n}`, amount: 100_000, customerId: customer.id }), 201);
  await ok(admin.patch(`/crm/deals/${deal.id}/stage`, { stage: 'won' }));
  return (await ok(pm.post('/erp/projects', { dealId: deal.id, name: deal.title }), 201)).project;
}
const cost = (extra) => ({ description: 'Train to client', category: 'travel', amount: 50_000, spentOn: today, ...extra });
const submit = async (who, extra) => (await ok(who.post('/erp/expenses', cost(extra)), 201)).expense;
const decide = (who, id, status, note) => who.patch(`/erp/expenses/${id}/decision`, { status, note });

describe('expenses', () => {
  test('are submitted, approved, and counted against their project only then', async () => {
    const project = await newProject();
    const expense = await submit(pm, { projectId: project.id });
    expect(expense).toMatchObject({ status: 'pending', project: { id: project.id }, currency: 'INR', canEdit: true, canDecide: false });
    expect((await ok(finance.get('/notifications'))).items[0]).toMatchObject({ link: '/app/erp/expenses', message: expect.stringContaining('INR 500.00') });
    const billing = async () => (await ok(pm.get(`/erp/projects/${project.id}`))).billing;
    expect(await billing()).toMatchObject({ costs: 0, contribution: 0 });

    await decide(pm, expense.id, 'approved').expect(403);
    await ok(decide(finance, expense.id, 'approved'));
    expect(await billing()).toMatchObject({ costs: 50_000, contribution: -50_000 });
    expect((await ok(pm.get('/notifications'))).items[0].message).toBe('Your expense Train to client was approved.');

    expect(code(await pm.put(`/erp/expenses/${expense.id}`, cost({ amount: 1 })))).toBe('EXPENSE_APPROVED');
    expect(code(await pm.delete(`/erp/expenses/${expense.id}`))).toBe('EXPENSE_APPROVED');
    expect(code(await decide(finance, expense.id, 'rejected', 'No'))).toBe('ALREADY_DECIDED');
    expect(code(await pm.delete(`/erp/projects/${project.id}`))).toBe('PROJECT_STARTED');

    // A mistaken approval can be withdrawn, which removes the cost again.
    await decide(finance, expense.id, 'pending').expect(400);
    await ok(decide(finance, expense.id, 'pending', 'Wrong amount'));
    expect(await billing()).toMatchObject({ costs: 0 });
    await ok(pm.put(`/erp/expenses/${expense.id}`, cost({ projectId: project.id, amount: 40_000 })));
  });

  test('a rejected expense can be corrected and submitted again', async () => {
    const { id } = await submit(pm);
    await decide(finance, id, 'rejected').expect(400);
    const { expense } = await ok(decide(finance, id, 'rejected', 'Wrong category'));
    expect(expense).toMatchObject({ status: 'rejected', note: 'Wrong category' });
    const again = await ok(pm.put(`/erp/expenses/${id}`, cost({ category: 'office' })));
    expect(again.expense).toMatchObject({ status: 'pending', note: '', category: 'office', decidedBy: null });
  });

  test('nobody approves their own while someone else can', async () => {
    const { id } = await submit(finance);
    expect(code(await decide(finance, id, 'approved'))).toBe('OWN_EXPENSE');
    await ok(decide(admin, id, 'approved'));
    // A sole approver is not stuck.
    const own = await submit(outsider);
    await ok(decide(outsider, own.id, 'approved'));
  });

  test('simultaneous decisions leave one outcome', async () => {
    const { id } = await submit(pm);
    const results = await Promise.all([decide(finance, id, 'approved'), decide(admin, id, 'rejected', 'No')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  test('stay within reach', async () => {
    const project = await newProject();
    const { id } = await submit(pm, { projectId: project.id, description: 'Private cost' });
    const listed = async (who) => (await ok(who.get('/erp/expenses?limit=100'))).items.map((e) => e.id);
    expect(await listed(pm)).toContain(id);
    expect(await listed(finance)).toContain(id);
    for (const who of [otherPm, outsider]) {
      expect(await listed(who)).not.toContain(id);
      await who.put(`/erp/expenses/${id}`, cost()).expect(404);
      await who.delete(`/erp/expenses/${id}`).expect(404);
      expect(code(await who.post('/erp/expenses', cost({ projectId: project.id })))).toBe('INVALID_PROJECT');
    }
    await decide(outsider, id, 'approved').expect(404);
    expect(code(await finance.put(`/erp/expenses/${id}`, cost()))).toBe('NOT_YOUR_EXPENSE');
    await staff.get('/erp/expenses').expect(403);
    await staff.post('/erp/expenses', cost()).expect(403);
    // The manager also sees what others spent on the project.
    const byFinance = await submit(finance, { projectId: project.id });
    expect(await listed(pm)).toContain(byFinance.id);
  });

  test('reject invalid input', async () => {
    for (const bad of [{ amount: 0 }, { amount: 1.5 }, { spentOn: addDays(today, 1) }, { spentOn: '2026-02-30' }, { category: 'bribes' }, { description: '' }]) {
      await pm.post('/erp/expenses', cost(bad)).expect(400);
    }
  });
});

describe('financial report', () => {
  const range = 'from=2025-01-01&to=2025-03-31';
  const report = (who, query = range) => who.get(`/erp/reports/financial?${query}`);
  const inOrg = (fn) => runInTenant(admin.organization.id, fn);
  let project;

  beforeAll(async () => {
    project = await newProject();
    const base = { projectId: project.id, customerId: project.customer.id, currency: 'INR' };
    const invoice = (number, issuedOn, subtotal, extra) => ({
      ...base, number, issuedOn, subtotal, tax: subtotal * 0.18, total: subtotal * 1.18, balance: subtotal * 1.18, dueDate: issuedOn, status: 'issued', items: [], ...extra,
    });
    await inOrg(async () => {
      const [first] = await Invoice.create([invoice('X-1', '2025-01-01', 100_000)]);
      await Invoice.create([invoice('X-2', '2025-03-31', 50_000)]);
      await Invoice.create([invoice('X-3', '2025-02-10', 20_000, { currency: 'USD' })]);
      await Invoice.create([invoice('X-4', '2025-02-10', 900_000, { status: 'void', balance: 0 })]);
      await Invoice.create([invoice('X-5', '2025-04-01', 700_000)]);
      await Invoice.create([invoice(null, null, 800_000, { status: 'draft', dueDate: '2025-02-01', balance: 0 })]);
      const pay = (requestKey, receivedOn, amount, extra) => ({ requestKey, receivedOn, amount, currency: 'INR', invoiceId: first._id, method: 'upi', recordedById: finance.user.id, ...extra });
      await Payment.create([pay('a', '2025-02-05', 60_000)]);
      await Payment.create([pay('b', '2025-02-06', 5_000, { reversedAt: new Date() })]);
      const spent = (spentOn, amount, extra) => ({ ...cost({ spentOn, amount }), currency: 'INR', projectId: project.id, submittedById: pm.user.id, status: 'approved', ...extra });
      await Expense.create([spent('2025-01-15', 30_000)]);
      await Expense.create([spent('2025-03-01', 12_000, { projectId: null, category: 'software' })]);
      await Expense.create([spent('2025-03-02', 999_000, { status: 'pending' })]);
      await Expense.create([spent('2024-12-31', 999_000)]);
    });
  });

  test('adds up issued invoices, receipts and approved costs', async () => {
    const r = await ok(report(finance));
    const inr = (amount) => ({ currency: 'INR', amount });
    const usd = (amount) => ({ currency: 'USD', amount });
    expect(r.invoiced).toEqual({ count: 3, total: [inr(177_000), usd(23_600)], beforeTax: [inr(150_000), usd(20_000)] });
    expect(r.collected).toEqual({ count: 1, total: [inr(60_000)] });
    expect(r.expenses).toEqual({ count: 2, total: [inr(42_000)] });
    expect(r.margin).toEqual([inr(108_000), usd(20_000)]);
    expect(r.months).toEqual([
      { month: '2025-01', invoiced: [inr(118_000)], collected: [], expenses: [inr(30_000)] },
      { month: '2025-02', invoiced: [usd(23_600)], collected: [inr(60_000)], expenses: [] },
      { month: '2025-03', invoiced: [inr(59_000)], collected: [], expenses: [inr(12_000)] },
    ]);
    expect(r.categories).toEqual([
      { category: 'software', count: 1, total: [inr(12_000)] },
      { category: 'travel', count: 1, total: [inr(30_000)] },
    ]);
    expect(r.projects).toEqual([
      { id: project.id, number: project.number, name: project.name, invoiced: [inr(150_000), usd(20_000)], costs: [inr(30_000)], contribution: [inr(120_000), usd(20_000)] },
    ]);
    expect(r.generalCosts).toEqual([inr(12_000)]);
  });

  test('project contributions and general costs add up to the margin', async () => {
    const r = await ok(report(finance));
    const inr = (rows) => rows.find((x) => x.currency === 'INR')?.amount ?? 0;
    expect(r.projects.reduce((sum, p) => sum + inr(p.contribution), 0) - inr(r.generalCosts)).toBe(inr(r.margin));
  });

  test('is limited to people with the permission, and to their company', async () => {
    await report(pm).expect(403);
    await report(staff).expect(403);
    const other = await ok(report(outsider));
    expect(other).toMatchObject({ invoiced: { count: 0 }, expenses: { count: 0 }, projects: [], margin: [] });
    await report(finance, 'from=2025-03-01&to=2025-01-01').expect(400);
    expect((await ok(finance.get('/dashboard'))).costs).toMatchObject({ expensesToApprove: expect.any(Number), marginThisMonth: expect.any(Array) });
    expect((await ok(pm.get('/dashboard'))).costs).toEqual({});
  });
});
