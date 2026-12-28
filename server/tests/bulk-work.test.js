import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { addMember, connect, disconnect, memberIdOf, registerCompany } from './helpers.js';

let admin; let rep;
beforeAll(async () => {
  await connect();
  admin = await registerCompany('Bulk');
  rep = await addMember(admin, 'sales_executive');
});
afterAll(disconnect);
const code = (res) => res.body.error?.code;

describe('lead import', () => {
  const rows = [
    { name: 'Asha', email: 'Asha@x.example', budget: 5000_00 },
    { name: 'Asha again', email: 'asha@X.example' },
    { name: '', email: 'nobody' },
    { name: 'Phone one', phone: '+91 98765 43210' },
    { name: 'Phone two', phone: '098765-43210' },
    { name: 'No contact', company: 'Co', ownerId: 'x', status: 'new', organizationId: '0123456789abcdef01234567' },
  ];
  test('checks first, then adds the good rows once', async () => {
    const check = (await admin.post('/crm/leads/import', { rows }).expect(200)).body;
    expect(check).toMatchObject({ ready: 3, imported: 0, duplicates: [{ row: 2 }, { row: 5 }], errors: [{ row: 3 }] });
    expect(check.errors[0].problems.map((p) => p.field).sort()).toEqual(['email', 'name']);
    expect((await admin.get('/crm/leads')).body.total).toBe(0);

    expect((await admin.post('/crm/leads/import', { rows, dryRun: false }).expect(201)).body.imported).toBe(3);
    const again = await admin.post('/crm/leads/import', { rows, dryRun: false });
    expect(code(again)).toBe('NOTHING_TO_IMPORT');
    const list = (await admin.get('/crm/leads')).body;
    expect(list.total).toBe(3);
    expect(list.items.every((l) => l.owner.id === admin.user.id && l.currency === 'INR')).toBe(true);
  });
  test('does not reveal leads the importer cannot open', async () => {
    const res = (await rep.post('/crm/leads/import', { rows: [rows[0]] }).expect(200)).body;
    expect(res).toMatchObject({ ready: 1, duplicates: [] });
    expect(code(await rep.post('/crm/leads/import', { rows: [rows[0]], ownerId: admin.user.id }))).toBe('CANNOT_REASSIGN');
  });
  test('takes 1,000 rows but not more, and only from people who may add leads', async () => {
    const many = (n) => Array.from({ length: n }, (_, i) => ({ name: `Lead ${i}`, email: `l${i}@many.example`, requirements: 'x'.repeat(300) }));
    expect((await admin.post('/crm/leads/import', { rows: many(1000) }).expect(200)).body.ready).toBe(1000);
    await admin.post('/crm/leads/import', { rows: many(1001) }).expect(400);
    const employee = await addMember(admin, 'employee');
    await employee.post('/crm/leads/import', { rows: many(1) }).expect(403);
  });
});

describe('handing over work', () => {
  test('moves everything unfinished, in one step, to someone who can do it', async () => {
    const lead = (await rep.post('/crm/leads', { name: 'Open lead' }).expect(201)).body.lead;
    const done = (await rep.post('/crm/leads', { name: 'Old lead' }).expect(201)).body.lead;
    await rep.post(`/crm/leads/${done.id}/convert`, { title: 'Old deal', amount: 100 }).expect(201);
    await rep.post('/crm/activities', { type: 'call', subject: 'Ring', dueAt: new Date().toISOString(), leadId: lead.id }).expect(201);
    const id = await memberIdOf(admin, rep);
    expect((await admin.get(`/members/${id}/work`).expect(200)).body.work).toMatchObject({ leads: 1, deals: 1, activities: 1, tasks: 0 });

    const employee = await addMember(admin, 'employee');
    const wrong = await admin.post(`/members/${id}/handover`, { toMemberId: await memberIdOf(admin, employee) });
    expect(code(wrong)).toBe('CANNOT_TAKE_OVER');
    expect((await admin.get(`/crm/leads/${lead.id}`)).body.lead.owner.id).toBe(rep.user.id);

    const next = await addMember(admin, 'sales_executive');
    const toMemberId = await memberIdOf(admin, next);
    // A leaver is usually deactivated first.
    await admin.patch(`/members/${id}`, { status: 'inactive' }).expect(200);
    expect((await admin.post(`/members/${id}/handover`, { toMemberId }).expect(200)).body.moved).toEqual({ leads: 1, deals: 1, activities: 1 });
    await next.get(`/crm/leads/${lead.id}`).expect(200);
    await next.get(`/crm/leads/${done.id}`).expect(404); // converted, so it stays with whoever did it
    expect((await next.get('/notifications')).body.items[0].message).toMatch(/is now yours: 1 leads, 1 deals, 1 activities/);
    expect(code(await admin.post(`/members/${toMemberId}/handover`, { toMemberId: id }))).toBe('INVALID_RECIPIENT');
    await next.post(`/members/${id}/handover`, { toMemberId }).expect(403);
  });

  test('moves direct reports without making anyone their own manager', async () => {
    const hr = await addMember(admin, 'hr_manager');
    const lead = await addMember(admin, 'project_manager');
    const add = async (person, managerId = null) =>
      (await admin.post('/hr/employees', { name: person.user.name, email: person.user.email, designation: 'Staff', joinedOn: '2026-01-05', managerId }).expect(201)).body.employee;
    const boss = await add(hr);
    const second = await add(lead, boss.id);
    const junior = await add(await addMember(admin, 'employee'), boss.id);
    await admin.post(`/members/${await memberIdOf(admin, hr)}/handover`, { toMemberId: await memberIdOf(admin, lead) }).expect(200);
    const managerOf = async (id) => (await admin.get(`/hr/employees/${id}`)).body.employee.manager?.id ?? null;
    expect(await managerOf(junior.id)).toBe(second.id);
    expect(await managerOf(second.id)).toBeNull();
  });
});

test('BUG-006 an edit from an outdated page is refused instead of overwriting', async () => {
  const { lead } = (await admin.post('/crm/leads', { name: 'Shared' }).expect(201)).body;
  const edit = (name, version) => admin.put(`/crm/leads/${lead.id}`, { name }).set(version === undefined ? {} : { 'If-Match': String(version) });
  const first = (await edit('First', lead.version).expect(200)).body.lead;
  const stale = await edit('Second', lead.version);
  expect([stale.status, code(stale)]).toEqual([409, 'CHANGED_MEANWHILE']);
  expect((await admin.get(`/crm/leads/${lead.id}`)).body.lead.name).toBe('First');
  await edit('Second', first.version).expect(200);
  await edit('No version sent', undefined).expect(200);
});
