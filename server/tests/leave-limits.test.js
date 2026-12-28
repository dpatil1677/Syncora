import { afterAll, beforeAll, expect, test } from '@jest/globals';
import { addMember, connect, disconnect, registerCompany } from './helpers.js';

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
let joiner;
let outsider;
const ids = {};
const hire = async (who, client, joinedOn) =>
  (await ok(who.post('/hr/employees', { name: client.user.name, designation: 'Designer', joinedOn, email: client.user.email }), 201)).employee.id;
const ask = (who, from, to = from, extra) => who.post('/hr/leaves', { type: 'annual', from, to, reason: 'Trip', ...extra });
const asked = async (...args) => (await ok(ask(...args), 201)).request;
const decide = (id, status, note) => hr.patch(`/hr/leaves/${id}/decision`, { status, note });
const balance = async (who, year, type = 'annual') => (await ok(who.get(`/hr/balances?year=${year}`))).items.find((b) => b.type === type);
const holiday = async (date, name = 'Founders Day') => (await ok(hr.post('/hr/holidays', { date, name }), 201)).holiday;
const setPolicy = (extra) => hr.put('/hr/leave-policy', { annual: 10, sick: 5, casual: null, ...extra });

beforeAll(async () => {
  await connect();
  admin = await registerCompany('Limits Co');
  hr = await addMember(admin, 'hr_manager');
  finance = await addMember(admin, 'finance_manager');
  worker = await addMember(admin, 'employee');
  joiner = await addMember(admin, 'employee');
  outsider = await registerCompany('Other Limits Co');
  ids.hr = await hire(admin, hr, '2020-01-01');
  ids.worker = await hire(hr, worker, '2020-01-01');
  ids.joiner = await hire(hr, joiner, '2030-09-16');
});
afterAll(disconnect);

test('without a policy nothing is limited', async () => {
  expect(await balance(worker, 2030)).toMatchObject({ allowance: null, left: null });
  const { id } = await asked(worker, '2030-03-04', '2030-04-26');
  await ok(worker.post(`/hr/leaves/${id}/cancel`));
});

test('requests reserve days, and going over the allowance is refused', async () => {
  await ok(setPolicy());
  const { id } = await asked(worker, '2030-03-04', '2030-03-11'); // six working days
  expect(await balance(worker, 2030)).toMatchObject({ allowance: 10, taken: 0, pending: 6, left: 4 });
  expect(code(await ask(worker, '2030-04-01', '2030-04-05'))).toBe('LEAVE_LIMIT');
  await asked(worker, '2030-04-01', '2030-04-04');
  await ok(decide(id, 'approved'));
  expect(await balance(worker, 2030)).toMatchObject({ taken: 6, pending: 4, left: 0 });
  expect(code(await ask(worker, '2030-05-06', '2030-05-06', { halfDay: true }))).toBe('LEAVE_LIMIT');
  // Other types have their own allowance, or none.
  for (const type of ['sick', 'casual', 'unpaid']) {
    const other = await asked(worker, '2030-05-06', '2030-05-06', { type });
    await ok(decide(other.id, 'rejected', 'x'));
  }
  // Withdrawn leave gives the days back.
  await ok(decide(id, 'cancelled', 'Plans changed'));
  expect(await balance(worker, 2030)).toMatchObject({ taken: 0, left: 6 });
});

test('two requests at once cannot both take the last days', async () => {
  const results = await Promise.all([ask(worker, '2030-06-03', '2030-06-07'), ask(worker, '2030-06-10', '2030-06-14')]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect((await balance(worker, 2030)).left).toBe(1);
});

test('leave over New Year uses each year’s allowance', async () => {
  // Monday 30 December 2030 to Friday 3 January 2031: two days, then three.
  expect(code(await ask(worker, '2030-12-30', '2031-01-03'))).toBe('LEAVE_LIMIT');
  await asked(worker, '2030-12-31', '2031-01-03');
  expect(await balance(worker, 2030)).toMatchObject({ left: 0 });
  expect(await balance(worker, 2031)).toMatchObject({ pending: 3, left: 7 });
});

test('the year someone joins is reduced to the months they are there', async () => {
  // September to December is four of 12 months: 3.33 days, in halves.
  expect(await balance(joiner, 2030)).toMatchObject({ allowance: 3.5 });
  expect(await balance(joiner, 2029)).toMatchObject({ allowance: 0 });
  expect(await balance(joiner, 2031)).toMatchObject({ allowance: 10 });
});

test('HR adjusts one person’s balance, but not their own', async () => {
  const adjust = (who, id, extra) => who.put(`/hr/balances/${id}`, { year: 2031, type: 'annual', days: 2.5, reason: 'Carried over', ...extra });
  await ok(adjust(hr, ids.worker));
  expect(await balance(worker, 2031)).toMatchObject({ allowance: 10, adjustment: 2.5, adjustmentReason: 'Carried over', left: 9.5 });
  await ok(adjust(hr, ids.worker, { days: 0 }));
  expect(await balance(worker, 2031)).toMatchObject({ adjustment: 0, left: 7 });
  expect(code(await adjust(hr, ids.hr))).toBe('OWN_BALANCE');
  await ok(adjust(admin, ids.hr));
  expect(fields(await adjust(hr, ids.worker, { days: 0.3 }))).toEqual(['days']);
  expect(fields(await adjust(hr, ids.worker, { type: 'unpaid' }))).toEqual(['type']);
  await adjust(worker, ids.worker).expect(403);
  await adjust(outsider, ids.worker).expect(404);
});

test('approval checks the allowance again', async () => {
  const { id } = await asked(worker, '2032-03-01', '2032-03-05');
  await ok(setPolicy({ annual: 4 }));
  expect(code(await decide(id, 'approved'))).toBe('LEAVE_LIMIT');
  await ok(hr.put(`/hr/balances/${ids.worker}`, { year: 2032, type: 'annual', days: 1, reason: 'Agreed' }));
  await ok(decide(id, 'approved'));
  expect((await balance(worker, 2032)).left).toBe(0);
  await ok(setPolicy());
});

test('holidays are not counted as leave, and changing them counts leave again', async () => {
  const wednesday = '2033-03-09';
  const { id } = await asked(worker, '2033-03-07', '2033-03-11');
  const daysOf = async () => (await ok(worker.get('/hr/leaves?limit=100'))).items.find((l) => l.id === id).days;
  const added = await holiday(wednesday);
  expect(await daysOf()).toBe(4);
  expect((await balance(worker, 2033)).left).toBe(6);
  expect((await ok(worker.get('/notifications'))).items[0].message).toContain('Founders Day on 9 Mar 2033 was added to the holidays');
  expect(fields(await ask(joiner, wednesday))).toEqual(['from']);
  expect((await ok(worker.get('/hr/availability?from=2033-03-01&to=2033-03-31'))).holidays).toEqual({ [wednesday]: 'Founders Day' });
  await hr.delete(`/hr/holidays/${added.id}`).expect(204);
  expect(await daysOf()).toBe(5);
});

test('holidays appear in attendance and cost nobody pay', async () => {
  // February 2025 has 20 working days, or 19 with the holiday.
  const added = await holiday('2025-02-05');
  const { days } = await ok(worker.get('/hr/attendance/month?month=2025-02'));
  expect(days.find((d) => d.date === '2025-02-05')).toMatchObject({ state: 'holiday', holiday: 'Founders Day' });
  await ok(hr.put(`/hr/salaries/${ids.worker}`, { from: '2025-01', earnings: [{ name: 'Basic', amount: 1_900_000 }], deductions: [] }));
  const unpaid = await asked(worker, '2025-02-04', '2025-02-06', { type: 'unpaid' });
  expect(unpaid.days).toBe(2);
  await ok(decide(unpaid.id, 'approved'));
  const { payroll, slips } = await ok(hr.post('/hr/payroll', { period: '2025-02' }), 201);
  expect(slips[0]).toMatchObject({ workingDays: 19, paidDays: 17, gross: 1_700_000 });

  // A changed holiday makes the draft outdated, and an approved month keeps its holidays.
  const second = await holiday('2025-02-12', 'Extra');
  const status = (who, value) => who.patch(`/hr/payroll/${payroll.id}/status`, { status: value });
  expect(code(await status(hr, 'submitted'))).toBe('PAYROLL_OUTDATED');
  await hr.delete(`/hr/holidays/${second.id}`).expect(204);
  await ok(status(hr, 'submitted'));
  await ok(status(finance, 'approved'));
  expect(code(await hr.delete(`/hr/holidays/${added.id}`))).toBe('MONTH_PAID');
  expect(code(await hr.post('/hr/holidays', { date: '2025-02-13', name: 'Late' }))).toBe('MONTH_PAID');
});

test('only HR changes holidays and allowances, and companies are separate', async () => {
  const { id } = await holiday('2034-01-02');
  expect(fields(await hr.post('/hr/holidays', { date: '2034-01-02', name: 'Again' }))).toEqual(['date']);
  expect(fields(await hr.post('/hr/holidays', { date: '2034-02-30', name: '' }))).toEqual(['date', 'name']);
  expect(fields(await setPolicy({ annual: -1, sick: 1.2 }))).toEqual(['annual', 'sick']);
  await worker.post('/hr/holidays', { date: '2034-01-03', name: 'Mine' }).expect(403);
  await worker.delete(`/hr/holidays/${id}`).expect(403);
  await worker.get('/hr/leave-policy').expect(403);
  await worker.put('/hr/leave-policy', { annual: 99, sick: 99, casual: 99 }).expect(403);
  await worker.get(`/hr/balances?employeeId=${ids.joiner}`).expect(404);
  expect((await ok(worker.get('/hr/holidays?year=2034'))).items).toHaveLength(1);
  expect((await ok(outsider.get('/hr/holidays?year=2034'))).items).toEqual([]);
  await outsider.delete(`/hr/holidays/${id}`).expect(404);
  await outsider.get(`/hr/balances?employeeId=${ids.worker}`).expect(404);
  expect((await ok(outsider.get('/hr/leave-policy'))).allowances).toEqual({ annual: null, sick: null, casual: null });
});
