import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { addDays, instantAt, todayIn } from '../src/core/money.js';
import { Attendance, Employee } from '../src/models/index.js';
import { weekday } from '../src/modules/hr/days.js';
import { addMember, clientFor, connect, disconnect, lastMail, memberIdOf, PASSWORD, post, registerCompany, roleId, uniqueEmail } from './helpers.js';

const zone = 'Asia/Kolkata';
const today = todayIn(zone);
const code = (res) => res.body.error?.code;
const fields = (res) => res.body.error?.details?.map((d) => d.field);
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};
// A Monday far enough away that nothing else in these tests touches it.
let monday = addDays(today, 14);
while (weekday(monday) !== 1) monday = addDays(monday, 1);
let lastMonday = addDays(today, -7);
while (weekday(lastMonday) !== 1) lastMonday = addDays(lastMonday, -1);

let admin;
let hr;
let lead;
let worker;
let peer;
let outsider;
let ids;
const profile = (extra) => ({ name: 'Asha Rao', designation: 'Designer', joinedOn: '2020-01-01', ...extra });
const hire = async (who, client, extra) => (await ok(who.post('/hr/employees', profile({ email: client.user.email, ...extra })), 201)).employee;

beforeAll(async () => {
  await connect();
  admin = await registerCompany('People Co');
  hr = await addMember(admin, 'hr_manager');
  lead = await addMember(admin, 'project_manager');
  worker = await addMember(admin, 'employee');
  peer = await addMember(admin, 'employee');
  outsider = await registerCompany('Other People Co');
  ids = { hr: (await hire(admin, hr, { name: 'Hema HR' })).id, lead: (await hire(hr, lead, { name: 'Lata Lead' })).id };
  ids.worker = (await hire(hr, worker, { name: 'Wasim Worker', managerId: ids.lead })).id;
  ids.peer = (await hire(hr, peer, { name: 'Pia Peer' })).id;
});
afterAll(disconnect);

const inOrg = (fn) => runInTenant(admin.organization.id, fn);
const askLeave = (who, extra) => who.post('/hr/leaves', { type: 'annual', from: monday, to: monday, reason: 'Family visit', ...extra });
const decide = (who, kind, id, status, note) => who.patch(`/hr/${kind}/${id}/decision`, { status, note });
const cancelAll = async (who) => {
  for (const { id, canCancel } of (await ok(who.get('/hr/leaves?limit=100'))).items) if (canCancel) await ok(who.post(`/hr/leaves/${id}/cancel`));
};

describe('employees', () => {
  test('onboarding creates the record and the invitation together, and joining links them', async () => {
    const { department } = await ok(hr.post('/departments', { name: 'Studio' }), 201);
    const email = uniqueEmail('new');
    const body = profile({ email, departmentId: department.id });
    expect(fields(await hr.post('/hr/employees', body))).toEqual(['roleId']);
    expect((await ok(hr.get(`/hr/employees?q=${email}`))).total).toBe(0);

    const { employee } = await ok(hr.post('/hr/employees', { ...body, roleId: await roleId(admin, 'employee') }), 201);
    expect(employee).toMatchObject({ code: expect.stringMatching(/^E-\d{4}$/), account: 'invited', hasAccount: false, department: { name: 'Studio' } });
    expect(code(await hr.post('/hr/employees', body))).toBe('ALREADY_EMPLOYEE');

    const joined = clientFor(await post('/invitations/accept', { token: lastMail(email).token, name: 'Asha', password: PASSWORD }));
    expect((await ok(hr.get(`/hr/employees/${employee.id}`))).employee).toMatchObject({ account: 'active', hasAccount: true });
    expect((await ok(joined.get('/hr/me'))).employee).toMatchObject({ id: employee.id, code: employee.code });
    const member = (await ok(admin.get('/members'))).items.find((m) => m.email === email);
    expect(member.department.name).toBe('Studio');

    // The department is one fact, whichever page changes it.
    await ok(admin.patch(`/members/${member.id}`, { departmentId: null }));
    expect((await ok(hr.get(`/hr/employees/${employee.id}`))).employee.department).toBeNull();
    await ok(hr.put(`/hr/employees/${employee.id}`, profile({ departmentId: department.id })));
    expect((await ok(admin.get('/members'))).items.find((m) => m.email === email).department.name).toBe('Studio');
    await hr.delete(`/departments/${department.id}`).expect(204);
    expect((await ok(hr.get(`/hr/employees/${employee.id}`))).employee.department).toBeNull();
  });

  test('HR cannot grant more access than they have, and a refused hire leaves nothing behind', async () => {
    const email = uniqueEmail('boss');
    const res = await hr.post('/hr/employees', profile({ email, roleId: await roleId(admin, 'organization_admin') }));
    expect(code(res)).toBe('PRIVILEGE_ESCALATION');
    expect((await ok(hr.get(`/hr/employees?q=${email}`))).total).toBe(0);
  });

  test('a mistaken record can be deleted, which revokes the invitation', async () => {
    const email = uniqueEmail('typo');
    const { employee } = await ok(hr.post('/hr/employees', profile({ email, roleId: await roleId(admin, 'employee') })), 201);
    const { token } = lastMail(email);
    await hr.delete(`/hr/employees/${employee.id}`).expect(204);
    expect(code(await post('/invitations/accept', { token, name: 'X', password: PASSWORD }))).toBe('TOKEN_INVALID');
    expect(code(await hr.delete(`/hr/employees/${ids.lead}`))).toBe('EMPLOYEE_HAS_REPORTS');
  });

  test('concurrent hires get different codes', async () => {
    const employeeRole = await roleId(admin, 'employee');
    const hires = await Promise.all([1, 2, 3].map(() => ok(hr.post('/hr/employees', profile({ email: uniqueEmail('many'), roleId: employeeRole })), 201)));
    expect(new Set(hires.map((h) => h.employee.code)).size).toBe(3);
  });

  test('reject invalid details and reporting loops', async () => {
    const edit = (id, extra) => hr.put(`/hr/employees/${id}`, profile(extra));
    expect(fields(await edit(ids.lead, { managerId: ids.worker }))).toEqual(['managerId']);
    expect(fields(await edit(ids.lead, { managerId: ids.lead }))).toEqual(['managerId']);
    expect(fields(await edit(ids.lead, { joinedOn: '2026-02-30' }))).toEqual(['joinedOn']);
    expect(fields(await edit(ids.lead, { dateOfBirth: addDays(today, 1) }))).toEqual(['dateOfBirth']);
    expect(fields(await edit(ids.lead, { designation: '' }))).toEqual(['designation']);
    const foreign = await hire(outsider, outsider);
    expect(code(await edit(ids.lead, { managerId: foreign.id }))).toBe('INVALID_MANAGER');
  });

  test('personal details stay with HR and the employee, and out of the audit log', async () => {
    await ok(hr.put(`/hr/employees/${ids.peer}`, profile({ name: 'Pia Peer', address: '12 Secret Lane' })));
    expect((await ok(peer.get('/hr/me'))).employee.address).toBe('12 Secret Lane');
    for (const who of [worker, lead]) {
      await who.get('/hr/employees').expect(403);
      await who.get(`/hr/employees/${ids.peer}`).expect(403);
      await who.put(`/hr/employees/${ids.peer}`, profile()).expect(403);
    }
    const log = JSON.stringify(await ok(admin.get('/audit-logs')));
    expect(log).toContain('address');
    expect(log).not.toContain('Secret Lane');
  });

  test('another company reaches nothing', async () => {
    const leave = (await ok(askLeave(worker), 201)).request;
    for (const res of await Promise.all([
      outsider.get(`/hr/employees/${ids.worker}`),
      outsider.put(`/hr/employees/${ids.worker}`, profile()),
      outsider.patch(`/hr/employees/${ids.worker}/status`, { status: 'left', leftOn: today }),
      outsider.delete(`/hr/employees/${ids.worker}`),
      outsider.get(`/hr/attendance/month?month=${today.slice(0, 7)}&employeeId=${ids.worker}`),
      decide(outsider, 'leaves', leave.id, 'approved'),
      outsider.post(`/hr/leaves/${leave.id}/cancel`),
    ])) {
      expect(res.status).toBe(404);
    }
    expect((await ok(outsider.get('/hr/leaves?scope=review'))).total).toBe(0);
    await cancelAll(worker);
  });
});

describe('attendance', () => {
  const minutesAgo = (n) => new Date(Date.now() - n * 60_000);
  const record = (employeeId, date, checkIn, checkOut = null) => inOrg(() => Attendance.create([{ employeeId, date, checkIn, checkOut }]));

  test('records one check-in and check-out a day', async () => {
    expect(code(await peer.post('/hr/attendance/check-out'))).toBe('NOT_CHECKED_IN');
    const results = await Promise.all([peer.post('/hr/attendance/check-in'), peer.post('/hr/attendance/check-in')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await ok(peer.get('/hr/me'))).today).toMatchObject({ checkIn: expect.any(String), checkOut: null });
    await ok(peer.post('/hr/attendance/check-out'));
    expect(code(await peer.post('/hr/attendance/check-in'))).toBe('DAY_RECORDED');
  });

  test('a shift past midnight ends on the day it began, but a forgotten one does not', async () => {
    const night = await addMember(admin, 'employee');
    const { id } = await hire(hr, night);
    await record(id, addDays(today, -1), minutesAgo(8 * 60));
    expect(code(await night.post('/hr/attendance/check-in'))).toBe('ALREADY_CHECKED_IN');
    expect((await ok(night.post('/hr/attendance/check-out'))).record.date).toBe(addDays(today, -1));

    const forgot = await addMember(admin, 'employee');
    const other = await hire(hr, forgot);
    await record(other.id, addDays(today, -1), minutesAgo(17 * 60));
    expect(code(await forgot.post('/hr/attendance/check-out'))).toBe('NOT_CHECKED_IN');
    await ok(forgot.post('/hr/attendance/check-in'), 201);
  });

  const correction = (extra) => ({ date: lastMonday, checkIn: '09:30', checkOut: '18:00', reason: 'Forgot to check in', ...extra });
  test('a correction changes the record only once the manager approves it', async () => {
    const { request } = await ok(worker.post('/hr/corrections', correction()), 201);
    expect(request).toMatchObject({ status: 'pending', isMine: true, canDecide: false, checkIn: instantAt(lastMonday, '09:30', zone).toISOString() });
    expect((await ok(lead.get('/notifications'))).items[0].message).toContain('Wasim Worker asked to correct attendance');
    expect(code(await worker.post('/hr/corrections', correction()))).toBe('ALREADY_REQUESTED');

    const dayOf = async (who) => {
      const { days } = await ok(who.get(`/hr/attendance/month?month=${lastMonday.slice(0, 7)}&employeeId=${ids.worker}`));
      return days.find((d) => d.date === lastMonday);
    };
    expect(await dayOf(worker)).toMatchObject({ state: 'missing' });
    await decide(peer, 'corrections', request.id, 'approved').expect(404);
    await decide(worker, 'corrections', request.id, 'approved').expect(404);
    await ok(decide(lead, 'corrections', request.id, 'approved'));
    expect(await dayOf(lead)).toMatchObject({ state: 'present', minutes: 510, corrected: true });
    expect(code(await decide(hr, 'corrections', request.id, 'rejected', 'No'))).toBe('ALREADY_DECIDED');
    expect(code(await decide(hr, 'corrections', request.id, 'cancelled', 'No'))).toBe('ALREADY_DECIDED');
    await peer.get(`/hr/attendance/month?month=${lastMonday.slice(0, 7)}&employeeId=${ids.worker}`).expect(404);
  });

  test('corrections reject impossible times', async () => {
    const bad = async (extra) => fields(await worker.post('/hr/corrections', correction(extra)));
    expect(await bad({ date: addDays(today, 1) })).toEqual(['date']);
    expect(await bad({ date: '2019-12-31' })).toEqual(['date']);
    expect(await bad({ checkOut: '' })).toEqual(['checkOut']);
    expect(await bad({ checkIn: '25:00' })).toEqual(['checkIn']);
    expect(await bad({ checkIn: '09:00', checkOut: '08:00' })).toEqual(['checkOut']);
    expect(await bad({ reason: '' })).toEqual(['reason']);
  });

  test('the day view shows only the people someone reviews', async () => {
    const names = async (who) => (await ok(who.get(`/hr/attendance/day?date=${lastMonday}&limit=100`))).items.map((i) => i.employee.name);
    expect(await names(lead)).toEqual(['Wasim Worker']);
    expect(await names(worker)).toEqual([]);
    expect(await names(hr)).toEqual(expect.arrayContaining(['Hema HR', 'Lata Lead', 'Pia Peer']));
    expect(await names(outsider)).not.toContain('Pia Peer');
  });
});

describe('leave', () => {
  test('counts working days, is approved by the manager, and shows when someone is away', async () => {
    // Friday to Monday spans a weekend.
    const from = addDays(monday, 4);
    const to = addDays(monday, 7);
    const { request } = await ok(askLeave(worker, { from, to }), 201);
    expect(request).toMatchObject({ status: 'pending', days: 2, canDecide: false, canCancel: true });
    expect((await ok(lead.get('/hr/leaves?scope=review&status=pending'))).items[0]).toMatchObject({ id: request.id, canDecide: true, isMine: false });
    expect((await ok(lead.get('/dashboard'))).people).toMatchObject({ leaveToDecide: 1 });
    const away = async (who) => (await ok(who.get(`/hr/availability?from=${from}&to=${to}`))).items;
    expect(await away(peer)).toEqual([]);

    await decide(worker, 'leaves', request.id, 'approved').expect(404);
    await decide(peer, 'leaves', request.id, 'approved').expect(404);
    await decide(lead, 'leaves', request.id, 'rejected').expect(400);
    await ok(decide(lead, 'leaves', request.id, 'approved'));
    expect((await ok(worker.get('/notifications'))).items[0].message).toContain('Your request was approved');
    // Colleagues see the dates, not why.
    expect(await away(peer)).toEqual([{ id: request.id, name: 'Wasim Worker', from, to, halfDay: false }]);
    expect(await away(outsider)).toEqual([]);

    // Project managers see it when they assign work.
    const people = (await ok(lead.get('/erp/people?role=assignee'))).items;
    expect(people.find((p) => p.id === worker.user.id).away).toEqual([{ from, to, halfDay: false }]);
    expect(people.find((p) => p.id === peer.user.id).away).toEqual([]);

    await ok(worker.post(`/hr/leaves/${request.id}/cancel`));
    expect(await away(peer)).toEqual([]);
  });

  test('rejects overlaps, empty periods and invalid dates', async () => {
    await ok(askLeave(worker, { from: monday, to: addDays(monday, 2) }), 201);
    expect(code(await askLeave(worker, { from: addDays(monday, 2), to: addDays(monday, 3) }))).toBe('OVERLAPPING_LEAVE');
    const bad = async (extra) => fields(await askLeave(worker, extra));
    expect(await bad({ from: addDays(monday, 5), to: addDays(monday, 6) })).toEqual(['from']);
    expect(await bad({ from: monday, to: addDays(monday, -1) })).toEqual(['to']);
    expect(await bad({ to: addDays(monday, 1), halfDay: true })).toEqual(['halfDay']);
    expect(await bad({ type: 'secret' })).toEqual(['type']);
    await cancelAll(worker);
    const { request } = await ok(askLeave(worker, { halfDay: true }), 201);
    expect(request.days).toBe(0.5);
    await cancelAll(worker);
  });

  test('two requests for the same day at once leave one', async () => {
    const results = await Promise.all([askLeave(worker), askLeave(worker)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    await cancelAll(worker);
  });

  test('nobody works and is on leave for the same day', async () => {
    expect(code(await askLeave(worker, { from: lastMonday, to: lastMonday }))).toBe('WORKED_THAT_DAY');
    const day = addDays(lastMonday, 1);
    const { request } = await ok(askLeave(worker, { type: 'sick', from: day, to: day }), 201);
    // The day is worked after all, before the leave is decided.
    const fix = await ok(worker.post('/hr/corrections', { date: day, checkIn: '10:00', checkOut: '17:00', reason: 'Came in' }), 201);
    await ok(decide(lead, 'corrections', fix.request.id, 'approved'));
    expect(code(await decide(lead, 'leaves', request.id, 'approved'))).toBe('WORKED_THAT_DAY');
    await ok(decide(lead, 'leaves', request.id, 'rejected', 'You worked'));
  });

  test('leave that has begun can only be withdrawn by whoever decides it', async () => {
    const day = addDays(lastMonday, 2);
    const { request } = await ok(askLeave(worker, { type: 'sick', from: day, to: day }), 201);
    await ok(decide(hr, 'leaves', request.id, 'approved'));
    expect((await ok(worker.get(`/hr/balances?year=${day.slice(0, 4)}`))).items.find((b) => b.type === 'sick')).toMatchObject({ allowance: null, taken: 1, left: null });
    expect(code(await worker.post(`/hr/leaves/${request.id}/cancel`))).toBe('CANNOT_CANCEL');
    expect(code(await worker.post('/hr/corrections', { date: day, checkIn: '10:00', checkOut: '17:00', reason: 'x' }))).toBe('ON_LEAVE');
    await decide(lead, 'leaves', request.id, 'cancelled').expect(400);
    expect((await ok(decide(lead, 'leaves', request.id, 'cancelled', 'Asked to'))).request).toMatchObject({ status: 'cancelled', note: 'Asked to' });
  });

  test('nobody decides their own request while someone else can', async () => {
    const { request } = await ok(askLeave(hr), 201);
    expect(request.canDecide).toBe(false);
    expect(code(await decide(hr, 'leaves', request.id, 'approved'))).toBe('OWN_REQUEST');
    await ok(decide(admin, 'leaves', request.id, 'approved'));
    // Someone running a company alone is not stuck.
    const own = await ok(askLeave(outsider), 201);
    expect(own.request.canDecide).toBe(true);
    await ok(decide(outsider, 'leaves', own.request.id, 'approved'));
  });
});

describe('leaving', () => {
  test('waits for open requests, tells administrators, and ends attendance and leave', async () => {
    const leaver = await addMember(admin, 'employee');
    const { id } = await hire(hr, leaver, { name: 'Leo Leaver' });
    const leave = (extra) => hr.patch(`/hr/employees/${id}/status`, { status: 'left', leftOn: today, ...extra });
    await ok(askLeave(leaver), 201);
    expect(code(await leave())).toBe('PENDING_REQUESTS');
    await cancelAll(leaver);
    expect(fields(await leave({ leftOn: addDays(today, 1) }))).toEqual(['leftOn']);
    expect(fields(await leave({ leftOn: '2019-01-01' }))).toEqual(['leftOn']);
    expect(code(await hr.delete(`/hr/employees/${id}`))).toBe('EMPLOYEE_HAS_HISTORY');
    await ok(leave());
    expect((await ok(admin.get('/notifications'))).items[0]).toMatchObject({ link: '/app/members', message: expect.stringContaining('Leo Leaver has left') });
    expect(code(await askLeave(leaver))).toBe('EMPLOYEE_LEFT');
    expect(code(await leaver.post('/hr/attendance/check-in'))).toBe('EMPLOYEE_LEFT');
    await ok(admin.patch(`/members/${await memberIdOf(admin, leaver)}`, { status: 'inactive' }));
    await leaver.get('/hr/me').expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
  });

  test('requests go to HR when the manager has left', async () => {
    const boss = await addMember(admin, 'employee');
    const bossId = (await hire(hr, boss, { name: 'Bo Boss' })).id;
    const report = await addMember(admin, 'employee');
    await hire(hr, report, { name: 'Ria Report', managerId: bossId });
    await ok(hr.patch(`/hr/employees/${bossId}/status`, { status: 'left', leftOn: today }));
    const { request } = await ok(askLeave(report), 201);
    expect((await ok(hr.get('/notifications'))).items[0].message).toContain('Ria Report asked for leave');
    await decide(boss, 'leaves', request.id, 'approved').expect(404);
    await ok(decide(hr, 'leaves', request.id, 'approved'));
  });
});

test('people without an employee record get a clear answer', async () => {
  const visitor = await addMember(admin, 'employee');
  expect(await ok(visitor.get('/hr/me'))).toEqual({ employee: null, canReview: false });
  expect(code(await visitor.post('/hr/attendance/check-in'))).toBe('NO_EMPLOYEE_RECORD');
  expect((await ok(visitor.get('/hr/leaves'))).total).toBe(0);
});

test('HR sees headcount and attendance', async () => {
  const { people } = await ok(hr.get('/dashboard'));
  expect(people.headcount).toBe(await inOrg(() => Employee.countDocuments({ status: 'active' })));
  expect(people.presentToday).toBeGreaterThanOrEqual(1);
  expect((await ok(peer.get('/dashboard'))).people).toEqual({});
});
