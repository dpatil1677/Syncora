import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { addDays, todayIn } from '../src/core/money.js';
import { AuditLog, Customer, Deal, Expense, Invoice, Lead, Payment, Project } from '../src/models/index.js';
import { addMember, connect, disconnect, lastMail, memberIdOf, PASSWORD, post, registerCompany, roleId, uniqueEmail } from './helpers.js';

/*
 * Runs three made-up companies of different size, currency and working week through a month of
 * business, then checks that every figure adds up and that none of them can touch another.
 * Step numbers follow section 22 of the audit brief.
 */
const COMPANIES = [
  { name: 'Marigold Studio', currency: 'INR', timezone: 'Asia/Kolkata', workingDays: [1, 2, 3, 4, 5], deals: [4_999_999], departments: ['Studio'] },
  { name: 'Northlight Systems', currency: 'USD', timezone: 'America/New_York', workingDays: [1, 2, 3, 4, 5], deals: [1_250_050, 80_000, 333_333], departments: ['Sales', 'Engineering', 'Finance'] },
  { name: 'Gulf Harbour Consulting', currency: 'KWD', timezone: 'Asia/Kuwait', workingDays: [0, 1, 2, 3, 4], deals: [2_500_125, 999], departments: ['Advisory', 'Operations'] },
];
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.request.method} ${res.request.url} gave ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};
const code = (res) => res.body.error?.code;
const world = [];

async function runMonth(plan) {
  const today = todayIn(plan.timezone);
  const admin = await registerCompany(plan.name); // 1
  const { organization } = await ok(admin.get('/organizations/current'));
  const profile = (settings) => ({
    name: plan.name, logoUrl: '', contact: { email: 'office@example.com', phone: '', address: '1 Main Street', website: '' },
    settings: { ...organization.settings, timezone: plan.timezone, currency: plan.currency, workingDays: plan.workingDays, ...settings },
  });
  await ok(admin.put('/organizations/current', profile())); // 2
  const departments = [];
  for (const name of plan.departments) departments.push((await ok(admin.post('/departments', { name }), 201)).department); // 3
  const { role: auditor } = await ok(admin.post('/roles', { name: 'Auditor', description: '', permissions: ['members.read', 'audit.read'] }), 201);

  const team = {}; // 4
  for (const key of ['hr_manager', 'sales_manager', 'sales_executive', 'project_manager', 'finance_manager']) team[key] = await addMember(admin, key);
  const { hr_manager: hr, sales_executive: rep, sales_manager: head, project_manager: pm, finance_manager: finance } = team;

  // 5: HR hires someone new, who joins through the invitation that comes with the employee record.
  const email = uniqueEmail('joiner');
  const { employee } = await ok(hr.post('/hr/employees', { name: 'Jo Joiner', email, designation: 'Designer', joinedOn: '2025-01-01', departmentId: departments[0].id, roleId: await roleId(admin, 'employee') }), 201);
  await post('/invitations/accept', { token: lastMail(email).token, name: 'Jo Joiner', password: PASSWORD }).expect(201);
  const joiner = await loginAs(email);

  const expected = { invoiced: 0, received: 0, won: 0 };
  for (const [i, unitPrice] of plan.deals.entries()) {
    const { lead } = await ok(head.post('/crm/leads', { name: `Buyer ${i}`, company: `Client ${i}`, email: `buyer${i}@example.com`, ownerId: rep.user.id }), 201); // 6
    const { dealId } = await ok(rep.post(`/crm/leads/${lead.id}/convert`, { title: `Contract ${i}`, amount: unitPrice }), 201); // 8
    const items = [{ description: 'Services', quantity: 1.5, unitPrice, taxRate: 5 }];
    const { quotation } = await ok(rep.post('/crm/quotations', { dealId, items, validUntil: '2099-12-31' }), 201); // 9
    await ok(rep.post(`/crm/quotations/${quotation.id}/send`, { email: `buyer${i}@example.com` }));
    await ok(rep.patch(`/crm/quotations/${quotation.id}/status`, { status: 'accepted' }).then((r) => (r.status === 404 ? rep.post(`/crm/quotations/${quotation.id}/decision`, { status: 'accepted' }) : r)));
    await ok(rep.patch(`/crm/deals/${dealId}/stage`, { stage: 'won' })); // 7: winning creates the customer
    expected.won += quotation.total;

    const { project } = await ok(pm.post('/erp/projects', { dealId, name: `Project ${i}` }), 201);
    const { invoice } = await ok(finance.post('/erp/invoices', { projectId: project.id, items, dueDate: addDays(today, 30) }), 201);
    // Same rule as the quotation: 1.5 times the price, rounded half up, then 5% tax rounded half up.
    const amount = Math.floor((unitPrice * 150 + 50) / 100);
    expect(invoice.total).toBe(amount + Math.floor((amount * 500 + 5000) / 10_000));
    expect(invoice.total).toBe(quotation.total);
    await ok(finance.post(`/erp/invoices/${invoice.id}/issue`, {}));
    expected.invoiced += invoice.total;
    // 10: a part payment sent twice by a nervous browser counts once. The rest follows for the first project only.
    const part = { requestKey: randomUUID(), amount: Math.floor(invoice.total / 3), receivedOn: today, method: 'bank_transfer' };
    await Promise.all([finance.post(`/erp/invoices/${invoice.id}/payments`, part), finance.post(`/erp/invoices/${invoice.id}/payments`, part)]);
    expected.received += part.amount;
    if (i === 0) {
      const rest = invoice.total - part.amount;
      expect(code(await finance.post(`/erp/invoices/${invoice.id}/payments`, { ...part, requestKey: randomUUID(), amount: rest + 1 }))).toBeTruthy();
      await finance.post(`/erp/invoices/${invoice.id}/payments`, { ...part, requestKey: randomUUID(), amount: rest }).expect(201);
      expected.received += rest;
    }
  }
  const { expense } = await ok(pm.post('/erp/expenses', { description: 'Software', category: 'software', amount: 12_345, spentOn: today }), 201);
  await ok(finance.patch(`/erp/expenses/${expense.id}/decision`, { status: 'approved' }));

  // 11
  await ok(joiner.post('/hr/attendance/check-in'), 201);
  await ok(joiner.post('/hr/attendance/check-out'));
  let day = addDays(today, 7);
  while (!plan.workingDays.includes(new Date(day).getUTCDay())) day = addDays(day, 1);
  const { request: leave } = await ok(joiner.post('/hr/leaves', { type: 'unpaid', from: day, to: day, reason: 'Moving house' }), 201).then((b) => ({ request: b.request ?? b.leave }));
  await ok(hr.patch(`/hr/leaves/${leave.id}/decision`, { status: 'approved' }));

  // 12 and 13
  await ok(hr.put(`/hr/salaries/${employee.id}`, { from: '2025-01', earnings: [{ name: 'Basic', amount: 300_000 }], deductions: [{ name: 'Insurance', amount: 5_000 }] }));
  const { payroll } = await ok(hr.post('/hr/payroll', { period: '2025-03' }), 201);
  await ok(hr.patch(`/hr/payroll/${payroll.id}/status`, { status: 'submitted' }));
  expect(code(await hr.patch(`/hr/payroll/${payroll.id}/status`, { status: 'approved' }))).toBeTruthy(); // not by the person who made it
  await ok(finance.patch(`/hr/payroll/${payroll.id}/status`, { status: 'approved' }));
  const { items: slips } = await ok(joiner.get('/hr/payslips'));
  expect(slips).toHaveLength(1);
  const pdf = await joiner.get(`/hr/payslips/${slips[0].id}/pdf`).expect(200);
  expect(pdf.headers['content-type']).toBe('application/pdf');

  return { plan, today, admin, team, joiner, employee, auditor, expected, profile, slip: slips[0] };
}
async function loginAs(email) {
  const { clientFor, login } = await import('./helpers.js');
  return clientFor(await login(email).expect(200));
}

beforeAll(async () => {
  await connect();
  // Side by side, as real companies are.
  world.push(...(await Promise.all(COMPANIES.map(runMonth))));
}, 60_000);
afterAll(disconnect);

describe.each(COMPANIES.map((c, i) => [c.name, i]))('%s', (_name, i) => {
  test('14: reports agree with what happened, to the smallest unit', async () => {
    const { team, today, expected, plan } = world[i];
    const range = `from=${addDays(today, -1)}&to=${addDays(today, 1)}`;
    const money = await ok(team.finance_manager.get(`/erp/reports/financial?${range}`));
    const only = (rows) => {
      expect(rows.map((r) => r.currency)).toEqual([plan.currency]);
      return rows[0].amount ?? rows[0].total;
    };
    expect(only(money.invoiced.total)).toBe(expected.invoiced);
    expect(only(money.collected.total)).toBe(expected.received);
    const sales = JSON.stringify(await ok(team.sales_manager.get(`/crm/reports/sales?${range}`)));
    expect(sales).toContain(String(expected.won));
  });

  test('14: every export holds exactly the rows of its list, with exact amounts', async () => {
    const { admin, plan, expected } = world[i];
    const n = plan.deals.length;
    const rows = async (path) => (await admin.get(`${path}?format=csv`).expect(200)).text.trim().split('\r\n').slice(1);
    const counts = { '/crm/leads': n, '/crm/deals': n, '/crm/customers': n, '/crm/contacts': n, '/crm/tickets': 1, '/erp/invoices': n, '/erp/payments': n + 1, '/erp/expenses': 2, '/hr/employees': 1 };
    const { items } = await ok(admin.get('/crm/customers'));
    await admin.post('/crm/tickets', { customerId: items[0].id, subject: 'Help, please', description: 'x', priority: 'high' }).expect(201);
    for (const [path, count] of Object.entries(counts)) expect([path, (await rows(path)).length]).toEqual([path, count]);

    const digits = plan.currency === 'KWD' ? 3 : 2;
    const received = (await rows('/erp/payments')).map((r) => r.split(',')).map((cells) => cells[cells.indexOf(plan.currency) - 1]);
    expect(received.every((v) => new RegExp(`^\\d+\\.\\d{${digits}}$`).test(v))).toBe(true);
    expect(received.reduce((sum, v) => sum + Number(v.replace('.', '')), 0)).toBe(expected.received);
  });

  test('the stored records balance', async () => {
    const { admin, plan } = world[i];
    await runInTenant(admin.organization.id, async () => {
      const [invoices, payments, customers, projects, salaries] = await Promise.all([Invoice.find(), Payment.find(), Customer.find(), Project.find(), Expense.find({ category: 'salaries' })]);
      expect(customers).toHaveLength(plan.deals.length);
      expect(projects).toHaveLength(plan.deals.length);
      expect(payments).toHaveLength(plan.deals.length + 1);
      for (const invoice of invoices) {
        const paid = payments.filter((p) => p.invoiceId.equals(invoice._id) && !p.reversedAt).reduce((sum, p) => sum + p.amount, 0);
        expect(invoice.balance).toBe(invoice.total - paid);
      }
      expect(new Set(invoices.map((v) => v.number)).size).toBe(invoices.length);
      expect(salaries.map((e) => e.amount)).toEqual([300_000]);
    });
  });

  test('15 to 17: settings, roles and access change at once, and can be undone', async () => {
    const { admin, team, joiner, auditor, profile } = world[i];
    await ok(admin.put('/organizations/current', profile({ workingDays: [1, 2, 3] })));
    expect((await ok(admin.get('/organizations/current'))).organization.settings.workingDays).toEqual([1, 2, 3]);

    const rep = team.sales_executive;
    const id = await memberIdOf(admin, rep);
    await rep.get('/audit-logs').expect(403);
    await ok(admin.patch(`/members/${id}`, { roleId: auditor.id }));
    await rep.get('/audit-logs').expect(200);
    await rep.get('/crm/leads').expect(403);
    await ok(admin.patch(`/members/${id}`, { status: 'inactive' }));
    await rep.get('/audit-logs').expect(403);
    await ok(admin.patch(`/members/${id}`, { status: 'active', roleId: await roleId(admin, 'sales_executive') }));
    await rep.get('/crm/leads').expect(200);
    await joiner.get('/members').expect((r) => expect([200, 403]).toContain(r.status));
  });

  test('18: nobody reaches another company, by address, search or export', async () => {
    const mine = world[i];
    for (const other of world.filter((w) => w !== mine)) {
      const targets = await runInTenant(other.admin.organization.id, async () => ({
        lead: (await Lead.findOne()).id, deal: (await Deal.findOne()).id, customer: (await Customer.findOne()).id, project: (await Project.findOne()).id, invoice: (await Invoice.findOne()).id,
      }));
      const paths = [
        `/crm/leads/${targets.lead}`, `/crm/deals/${targets.deal}`, `/crm/customers/${targets.customer}`, `/erp/projects/${targets.project}`, `/erp/invoices/${targets.invoice}`,
        `/erp/invoices/${targets.invoice}/pdf`, `/hr/employees/${other.employee.id}`, `/hr/salaries/${other.employee.id}`, `/hr/payslips/${other.slip.id}/pdf`,
      ];
      for (const path of paths) expect([path, (await mine.admin.get(path)).status]).toEqual([path, 404]);
      await mine.admin.post(`/erp/invoices/${targets.invoice}/payments`, { requestKey: randomUUID(), amount: 1, receivedOn: mine.today, method: 'cash' }).expect(404);
      await mine.admin.post('/auth/switch-organization', { organizationId: other.admin.organization.id }).expect(403);
      expect((await mine.admin.get('/crm/leads?format=csv')).text.split('\r\n').length - 2).toBe(mine.plan.deals.length);
    }
  });
});

test('19 and 20: a failure in the middle of a change leaves nothing behind, and a retry works', async () => {
  const { admin, team, today } = world[0];
  const snapshot = () => runInTenant(admin.organization.id, async () => [await Lead.countDocuments(), await Deal.countDocuments(), await AuditLog.countDocuments()]);
  const { lead } = await ok(team.sales_executive.post('/crm/leads', { name: 'Unlucky' }), 201);
  const before = await snapshot();
  // The last write of the change fails, as when the database goes away.
  const broken = jest.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('connection lost'));
  const res = await team.sales_executive.post(`/crm/leads/${lead.id}/convert`, { title: 'Half done', amount: 1 });
  broken.mockRestore();
  expect(res.status).toBe(500);
  expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  expect(await snapshot()).toEqual(before);
  await ok(team.sales_executive.post(`/crm/leads/${lead.id}/convert`, { title: 'Half done', amount: 1 }), 201);

  // Twenty invoices issued at the same moment still get twenty different numbers in a row.
  const project = await runInTenant(admin.organization.id, () => Project.findOne());
  const drafts = [];
  for (let i = 0; i < 20; i += 1) drafts.push((await ok(team.finance_manager.post('/erp/invoices', { projectId: project.id, items: [{ description: 'x', quantity: 1, unitPrice: 100, taxRate: 0 }], dueDate: addDays(today, 5) }), 201)).invoice.id);
  const numbers = (await Promise.all(drafts.map((id) => ok(team.finance_manager.post(`/erp/invoices/${id}/issue`, {}))))).map((b) => Number(b.invoice.number.split('-').at(-1))).sort((a, b) => a - b);
  expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => numbers[0] + i));
});
