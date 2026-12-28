import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { addDays, todayIn } from '../src/core/money.js';
import { Leave, Payslip } from '../src/models/index.js';
import { addMember, connect, disconnect, registerCompany } from './helpers.js';

const today = todayIn('Asia/Kolkata');
const code = (res) => res.body.error?.code;
const fields = (res) => res.body.error?.details?.map((d) => d.field);
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};

let admin;
let hr;
let finance;
let worker;
let peer;
let outsider;
const ids = {};
const inOrg = (fn) => runInTenant(admin.organization.id, fn);
const hire = async (who, client, extra) => {
  const body = { name: 'Someone', designation: 'Designer', joinedOn: '2024-01-01', email: client.user.email, ...extra };
  return (await ok(who.post('/hr/employees', body), 201)).employee.id;
};
const salary = (from, basic, deductions = []) => ({ from, earnings: [{ name: 'Basic', amount: basic }], deductions });
const unpaid = (employeeId, from, to, extra) =>
  inOrg(() => Leave.create([{ employeeId, type: 'unpaid', from, to, days: 1, reason: 'x', status: 'approved', ...extra }]));
const status = (who, id, body) => who.patch(`/hr/payroll/${id}/status`, body);
const start = (period) => ok(hr.post('/hr/payroll', { period }), 201);
const approveNow = async (id) => {
  await ok(status(hr, id, { status: 'submitted' }));
  return ok(status(finance, id, { status: 'approved' }));
};
const slipOf = (body, id) => body.slips.find((p) => p.employee.id === id);

beforeAll(async () => {
  await connect();
  admin = await registerCompany('Payroll Co');
  hr = await addMember(admin, 'hr_manager');
  finance = await addMember(admin, 'finance_manager');
  worker = await addMember(admin, 'employee');
  peer = await addMember(admin, 'employee');
  outsider = await registerCompany('Other Payroll Co');
  ids.worker = await hire(hr, worker, { name: 'Wasim Worker' });
  // Joined on a Monday, halfway through February 2025.
  ids.peer = await hire(hr, peer, { name: 'Pia Peer', joinedOn: '2025-02-17' });
  ids.finance = await hire(hr, finance, { name: 'Fay Finance' });
  await ok(hr.put(`/hr/salaries/${ids.worker}`, salary('2025-01', 5_000_000, [{ name: 'Provident fund', amount: 180_000 }])));
  await ok(hr.put(`/hr/salaries/${ids.peer}`, salary('2025-02', 3_000_001)));
});
afterAll(disconnect);

describe('salaries', () => {
  test('keep a history, and a raise leaves earlier months alone', async () => {
    await ok(hr.put(`/hr/salaries/${ids.worker}`, salary('2025-06', 6_000_000)));
    const { items } = await ok(hr.get(`/hr/salaries/${ids.worker}`));
    expect(items.map((i) => [i.from, i.earnings[0].amount])).toEqual([['2025-06', 6_000_000], ['2025-01', 5_000_000]]);
  });

  test('are only for people who prepare payroll, and stay out of the audit log', async () => {
    for (const who of [worker, finance]) {
      await who.get(`/hr/salaries/${ids.worker}`).expect(403);
      await who.put(`/hr/salaries/${ids.worker}`, salary('2025-01', 1)).expect(403);
    }
    await outsider.get(`/hr/salaries/${ids.worker}`).expect(404);
    await outsider.put(`/hr/salaries/${ids.worker}`, salary('2025-01', 1)).expect(404);
    const log = JSON.stringify(await ok(admin.get('/audit-logs')));
    expect(log).toContain('Wasim Worker, from June 2025');
    expect(log).not.toContain('6000000');
  });

  test('reject invalid input', async () => {
    const bad = async (body) => fields(await hr.put(`/hr/salaries/${ids.worker}`, body));
    expect(await bad({ from: '2025-13', earnings: [{ name: 'Basic', amount: 1 }] })).toEqual(['from']);
    expect(await bad({ from: '2023-12', earnings: [{ name: 'Basic', amount: 1 }] })).toEqual(['from']);
    expect(await bad({ from: '2025-01', earnings: [] })).toEqual(['earnings']);
    expect(await bad({ from: '2025-01', earnings: [{ name: 'Basic', amount: 1.5 }] })).toEqual(['earnings.0.amount']);
    expect(await bad({ from: '2025-01', earnings: [{ name: 'Basic', amount: 1 }, { name: 'basic', amount: 1 }] })).toEqual(['earnings.1.name']);
  });
});

describe('payroll', () => {
  let id;
  test('pays for working days, less unpaid leave', async () => {
    // 20 working days in the month. Friday to Monday is two of them, and the half day makes 2.5.
    await unpaid(ids.worker, '2025-02-07', '2025-02-10');
    await unpaid(ids.worker, '2025-02-12', '2025-02-12', { halfDay: true });
    await unpaid(ids.worker, '2025-02-20', '2025-02-20', { type: 'annual' });
    await unpaid(ids.worker, '2025-02-21', '2025-02-21', { status: 'pending' });
    const body = await start('2025-02');
    id = body.payroll.id;
    expect(slipOf(body, ids.worker)).toMatchObject({
      workingDays: 20, paidDays: 17.5, unpaidDays: 2.5, unrecordedDays: 16,
      earnings: [{ name: 'Basic', amount: 4_375_000 }], gross: 4_375_000, totalDeductions: 180_000, net: 4_195_000,
    });
    // Ten of 20 days: half of 30,000.01 rounds up.
    expect(slipOf(body, ids.peer)).toMatchObject({ paidDays: 10, gross: 1_500_001, net: 1_500_001 });
    expect(body.payroll).toMatchObject({ status: 'draft', employees: 2, net: 5_695_001, undecidedLeave: 1, missing: [{ name: 'Fay Finance', reason: 'no_salary' }] });
    expect(code(await hr.post('/hr/payroll', { period: '2025-02' }))).toBe('PAYROLL_EXISTS');
    expect(fields(await hr.post('/hr/payroll', { period: addDays(`${today.slice(0, 7)}-01`, 40).slice(0, 7) }))).toEqual(['period']);
  });

  test('takes adjustments, and must be recalculated when records change', async () => {
    const worked = slipOf(await ok(hr.get(`/hr/payroll/${id}`)), ids.worker);
    const adjust = (adjustments) => hr.put(`/hr/payroll/${id}/payslips/${worked.id}`, { adjustments });
    const tooMuch = await ok(adjust([{ kind: 'deduction', name: 'Advance', amount: 9_000_000 }]));
    expect(slipOf(tooMuch, ids.worker).net).toBeLessThan(0);
    expect(code(await status(hr, id, { status: 'submitted' }))).toBe('NEGATIVE_PAY');
    const bonus = await ok(adjust([{ kind: 'earning', name: 'Bonus', amount: 100_000 }, { kind: 'deduction', name: 'Advance', amount: 50_000 }]));
    expect(slipOf(bonus, ids.worker)).toMatchObject({ gross: 4_475_000, totalDeductions: 230_000, net: 4_245_000 });

    await unpaid(ids.peer, '2025-02-28', '2025-02-28');
    expect(code(await status(hr, id, { status: 'submitted' }))).toBe('PAYROLL_OUTDATED');
    const again = await ok(hr.post(`/hr/payroll/${id}/recalculate`));
    expect(slipOf(again, ids.peer).paidDays).toBe(9);
    expect(slipOf(again, ids.worker).net).toBe(4_245_000);
  });

  test('is approved by someone else, once, with one linked expense', async () => {
    await status(finance, id, { status: 'submitted' }).expect(403);
    expect(code(await status(finance, id, { status: 'approved' }))).toBe('PAYROLL_NOT_SUBMITTED');
    await ok(status(hr, id, { status: 'submitted' }));
    expect((await ok(finance.get('/dashboard'))).people).toMatchObject({ payrollToApprove: 1 });
    expect((await ok(finance.get('/notifications'))).items[0].message).toBe('Payroll for February 2025 is waiting for approval.');
    await status(hr, id, { status: 'approved' }).expect(403);
    const slip = slipOf(await ok(hr.get(`/hr/payroll/${id}`)), ids.worker);
    expect(code(await hr.put(`/hr/payroll/${id}/payslips/${slip.id}`, { adjustments: [] }))).toBe('PAYROLL_NOT_DRAFT');
    expect(code(await hr.delete(`/hr/payroll/${id}`))).toBe('PAYROLL_NOT_DRAFT');

    // Sent back with a reason, then submitted again.
    expect(fields(await status(finance, id, { status: 'draft' }))).toEqual(['note']);
    expect((await ok(status(finance, id, { status: 'draft', note: 'Check the bonus' }))).payroll).toMatchObject({ status: 'draft', note: 'Check the bonus' });
    await ok(status(hr, id, { status: 'submitted' }));

    expect((await ok(worker.get('/hr/payslips'))).total).toBe(0);
    await worker.get(`/hr/payslips/${slip.id}/pdf`).expect(404);
    await Promise.all([ok(status(finance, id, { status: 'approved' })), ok(status(finance, id, { status: 'approved' }))]);

    const { items } = await ok(finance.get('/erp/expenses?category=salaries'));
    expect(items).toHaveLength(1);
    // Gross: 4,475,000 and nine twentieths of 3,000,001.
    expect(items[0]).toMatchObject({ amount: 5_825_000, spentOn: '2025-02-28', status: 'approved', isPayroll: true, canDecide: false });
    expect(code(await finance.patch(`/erp/expenses/${items[0].id}/decision`, { status: 'pending', note: 'x' }))).toBe('PAYROLL_EXPENSE');
    const report = await ok(finance.get('/erp/reports/financial?from=2025-02-01&to=2025-02-28'));
    expect(report.expenses).toEqual({ count: 1, total: [{ currency: 'INR', amount: 5_825_000 }] });
    expect(code(await finance.post('/erp/expenses', { description: 'Fake', category: 'salaries', amount: 1, spentOn: today }))).toBe('VALIDATION_FAILED');
  });

  test('approved payroll is final', async () => {
    for (const next of [{ status: 'draft', note: 'x' }, { status: 'submitted' }]) await status(hr, id, next).expect(409);
    expect(code(await hr.post(`/hr/payroll/${id}/recalculate`))).toBe('PAYROLL_NOT_DRAFT');
    expect(code(await hr.delete(`/hr/payroll/${id}`))).toBe('PAYROLL_NOT_DRAFT');
    expect(fields(await hr.put(`/hr/salaries/${ids.worker}`, salary('2025-02', 1)))).toEqual(['from']);
    expect(code(await hr.delete(`/hr/employees/${ids.worker}`))).toBe('EMPLOYEE_HAS_HISTORY');
    // A renamed employee keeps the name they were paid under.
    const { employee } = await ok(hr.get(`/hr/employees/${ids.worker}`));
    await ok(hr.put(`/hr/employees/${ids.worker}`, { name: 'New Name', designation: 'Lead', joinedOn: employee.joinedOn }));
    expect((await ok(worker.get('/hr/payslips'))).items).toMatchObject([{ period: '2025-02', net: 4_245_000, employee: { name: 'Wasim Worker', designation: 'Designer' } }]);
  });

  test('slips open for their owner and payroll staff only', async () => {
    const { slips } = await ok(finance.get(`/hr/payroll/${id}`));
    const path = `/hr/payslips/${slips.find((p) => p.employee.id === ids.worker).id}/pdf`;
    for (const who of [worker, hr, finance]) {
      const pdf = await who.get(path).expect(200);
      expect(pdf.headers['content-disposition']).toMatch(/Salary-slip-2025-02-E-\d{4}\.pdf/);
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    }
    for (const who of [peer, outsider]) await who.get(path).expect(404);
    for (const who of [worker, peer]) {
      await who.get('/hr/payroll').expect(403);
      await who.get(`/hr/payroll/${id}`).expect(403);
    }
  });

  test('another company reaches nothing', async () => {
    const [slip] = await inOrg(() => Payslip.find());
    for (const res of await Promise.all([
      outsider.get(`/hr/payroll/${id}`),
      outsider.post(`/hr/payroll/${id}/recalculate`),
      outsider.put(`/hr/payroll/${id}/payslips/${slip.id}`, { adjustments: [] }),
      status(outsider, id, { status: 'approved' }),
      outsider.delete(`/hr/payroll/${id}`),
    ])) {
      expect(res.status).toBe(404);
    }
    expect((await ok(outsider.get('/hr/payroll'))).total).toBe(0);
  });

  test('uses the salary of its month, and shows what changed since the last one', async () => {
    const june = await start('2025-06');
    expect(slipOf(june, ids.worker)).toMatchObject({ gross: 6_000_000, totalDeductions: 0, previousNet: 4_245_000 });
    await hr.delete(`/hr/payroll/${june.payroll.id}`).expect(204);
    expect((await ok(hr.get('/hr/payroll'))).total).toBe(1);
  });

  test('the expense is optional, and nobody with zero paid days is charged', async () => {
    await unpaid(ids.worker, '2025-03-01', '2025-03-31');
    const { payroll, slips } = await start('2025-03');
    expect(slips.find((p) => p.employee.id === ids.worker)).toMatchObject({ paidDays: 0, gross: 0, totalDeductions: 0, net: 0 });
    await ok(status(hr, payroll.id, { status: 'submitted' }));
    const approved = await ok(status(finance, payroll.id, { status: 'approved', recordExpense: false }));
    expect(approved.payroll).toMatchObject({ status: 'approved', hasExpense: false });
    expect((await ok(finance.get('/erp/expenses?category=salaries'))).total).toBe(1);
  });

  test('unpaid leave decided after a month was paid is flagged to whoever prepares payroll', async () => {
    const { payroll } = await start('2025-04');
    await approveNow(payroll.id);
    const { request } = await ok(worker.post('/hr/leaves', { type: 'unpaid', from: '2025-04-15', to: '2025-04-15', reason: 'Late request' }), 201);
    await ok(hr.patch(`/hr/leaves/${request.id}/decision`, { status: 'approved' }));
    expect((await ok(hr.get('/notifications'))).items[0].message).toContain('payroll for April 2025 was approved');
  });

  test('a submitter approves their own only when nobody else can', async () => {
    const { payroll } = await start('2025-05');
    await ok(status(admin, payroll.id, { status: 'submitted' }));
    expect(code(await status(admin, payroll.id, { status: 'approved' }))).toBe('OWN_PAYROLL');
    const own = await hire(outsider, outsider);
    await ok(outsider.put(`/hr/salaries/${own}`, salary('2025-05', 100)));
    const alone = await ok(outsider.post('/hr/payroll', { period: '2025-05' }), 201);
    await ok(status(outsider, alone.payroll.id, { status: 'submitted' }));
    await ok(status(outsider, alone.payroll.id, { status: 'approved' }));
  });

  test('nobody with a salary means nothing to submit', async () => {
    const { payroll } = await ok(outsider.post('/hr/payroll', { period: '2024-02' }), 201);
    expect(code(await status(outsider, payroll.id, { status: 'submitted' }))).toBe('PAYROLL_EMPTY');
  });
});
