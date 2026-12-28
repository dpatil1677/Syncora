import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { ALL_PERMISSIONS } from '../src/core/permissions.js';
import { Invitation, User } from '../src/models/index.js';
import {
  addMember, clientFor, connect, disconnect, lastMail, login, memberIdOf, PASSWORD, post, registerCompany, roleId, uniqueEmail,
} from './helpers.js';

beforeAll(connect);
afterAll(disconnect);

let admin;
beforeEach(async () => {
  admin = await registerCompany('Access Co');
});
const code = (res) => res.body.error?.code;

describe('role permissions', () => {
  test('employees are denied everything their role does not allow', async () => {
    const employee = await addMember(admin, 'employee');
    const id = await memberIdOf(admin, employee);
    await employee.get('/departments').expect(200);
    const denied = [
      employee.get('/members'),
      employee.patch(`/members/${id}`, { status: 'inactive' }),
      employee.get('/roles'),
      employee.post('/roles', { name: 'Mine', permissions: ALL_PERMISSIONS }),
      employee.get('/invitations'),
      employee.post('/departments', { name: 'Mine' }),
      employee.get('/audit-logs'),
      employee.put('/organizations/current', {}),
      employee.get('/platform/organizations'),
    ];
    for (const res of await Promise.all(denied)) expect(res.status).toBe(403);
    expect((await employee.get('/dashboard')).body.metrics).toEqual({ departments: 0 });
  });

  test('custom roles take effect at once, without signing in again', async () => {
    const { role } = (await admin.post('/roles', { name: 'Auditor', permissions: ['audit.read'] }).expect(201)).body;
    const auditor = await addMember(admin, role.id);
    await auditor.get('/audit-logs').expect(200);
    await admin.put(`/roles/${role.id}`, { name: 'Auditor', permissions: [] }).expect(200);
    await auditor.get('/audit-logs').expect(403);
  });

  test('built-in roles are locked, and roles in use cannot be deleted', async () => {
    const builtIn = await roleId(admin, 'employee');
    expect(code(await admin.put(`/roles/${builtIn}`, { name: 'Hi', permissions: [] }))).toBe('SYSTEM_ROLE');
    const { role } = (await admin.post('/roles', { name: 'Temp', permissions: [] })).body;
    expect(code(await admin.post('/roles', { name: 'TEMP', permissions: [] }))).toBe('DUPLICATE');
    await admin.post('/invitations', { email: uniqueEmail(), roleId: role.id }).expect(201);
    expect(code(await admin.delete(`/roles/${role.id}`))).toBe('ROLE_IN_USE');
  });

  test('nobody can grant or gain more access than they have', async () => {
    const permissions = ['roles.read', 'roles.manage', 'members.read', 'members.manage', 'members.invite'];
    const { role } = (await admin.post('/roles', { name: 'Team lead', permissions })).body;
    const lead = await addMember(admin, role.id);
    const employee = await addMember(admin, 'employee');
    const adminRole = await roleId(admin, 'organization_admin');
    const everything = { name: 'Everything', permissions: ALL_PERMISSIONS };
    const attempts = [
      lead.post('/roles', everything),
      lead.put(`/roles/${role.id}`, everything),
      lead.post('/invitations', { email: uniqueEmail(), roleId: adminRole }),
      lead.patch(`/members/${await memberIdOf(admin, employee)}`, { roleId: adminRole }),
      lead.patch(`/members/${await memberIdOf(admin, admin)}`, { status: 'inactive' }),
    ];
    for (const res of await Promise.all(attempts)) expect(code(res)).toBe('PRIVILEGE_ESCALATION');
    const self = await memberIdOf(admin, lead);
    expect(code(await lead.patch(`/members/${self}`, { roleId: adminRole }))).toBe('SELF_CHANGE');
  });
});

describe('members', () => {
  test('deactivated members lose access immediately and can be restored', async () => {
    const employee = await addMember(admin, 'employee');
    const id = await memberIdOf(admin, employee);
    await admin.patch(`/members/${id}`, { status: 'inactive' }).expect(200);
    expect(code(await employee.get('/departments'))).toBe('NOT_A_MEMBER');
    expect((await login(employee.user.email)).body.organization).toBeNull();
    await admin.patch(`/members/${id}`, { status: 'active' }).expect(200);
    await employee.get('/departments').expect(200);
  });

  test('two admins removing each other at the same time leave one admin', async () => {
    const second = await addMember(admin, 'organization_admin');
    const [one, two] = [await memberIdOf(admin, admin), await memberIdOf(admin, second)];
    const results = await Promise.all([
      admin.patch(`/members/${two}`, { status: 'inactive' }),
      second.patch(`/members/${one}`, { status: 'inactive' }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });

  test('changes are audited and the member is notified', async () => {
    const employee = await addMember(admin, 'employee');
    const id = await memberIdOf(admin, employee);
    await admin.patch(`/members/${id}`, { roleId: await roleId(admin, 'hr_manager') }).expect(200);
    const { items } = (await admin.get('/audit-logs')).body;
    expect(items[0]).toMatchObject({
      event: 'member.updated',
      actor: 'Access Co Admin',
      metadata: { before: { role: 'Employee' }, after: { role: 'HR manager' } },
    });
    const inbox = (await employee.get('/notifications')).body;
    expect(inbox.items[0].message).toBe('Your role is now HR manager.');
    await admin.post(`/notifications/${inbox.items[0].id}/read`).expect(404); // not the admin's
    await employee.post(`/notifications/${inbox.items[0].id}/read`).expect(204);
    expect((await employee.get('/notifications')).body.unread).toBe(0);
  });

  test('deleting a department clears it from members', async () => {
    const { department } = (await admin.post('/departments', { name: 'Ops' })).body;
    const id = await memberIdOf(admin, admin);
    await admin.patch(`/members/${id}`, { departmentId: department.id }).expect(200);
    await admin.delete(`/departments/${department.id}`).expect(204);
    expect((await admin.get('/members')).body.items[0].department).toBeNull();
  });
});

describe('invitations', () => {
  const invite = async (email) =>
    (await admin.post('/invitations', { email, roleId: await roleId(admin, 'employee') }).expect(201)).body.invitation;
  const accept = (token, password = PASSWORD) => post('/invitations/accept', { token, name: 'Nia', password });

  test('can be used once, even by concurrent requests', async () => {
    const email = uniqueEmail();
    await invite(email);
    const { token } = lastMail(email);
    const results = await Promise.all([accept(token), accept(token)]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    await accept(token).expect(400);
    expect((await admin.get('/members')).body.items).toHaveLength(2);
  });

  test('fail when expired, revoked or replaced', async () => {
    const [expired, revoked, resent] = [uniqueEmail(), uniqueEmail(), uniqueEmail()];
    await invite(expired);
    await runInTenant(admin.organization.id, () =>
      Invitation.updateOne({ email: expired }, { expiresAt: new Date(Date.now() - 1000) }),
    );
    await accept(lastMail(expired).token).expect(400);

    await admin.delete(`/invitations/${(await invite(revoked)).id}`).expect(204);
    await accept(lastMail(revoked).token).expect(400);

    const { id } = await invite(resent);
    const { token: old } = lastMail(resent);
    await admin.post(`/invitations/${id}/resend`).expect(200);
    await accept(old).expect(400);
    await accept(lastMail(resent).token).expect(201);
  });

  test('rejects duplicate invitations and existing members', async () => {
    const email = uniqueEmail();
    await invite(email);
    const employeeRole = await roleId(admin, 'employee');
    expect(code(await admin.post('/invitations', { email, roleId: employeeRole }))).toBe('ALREADY_INVITED');
    expect(code(await admin.post('/invitations', { email: admin.user.email, roleId: employeeRole }))).toBe('ALREADY_MEMBER');
  });

  test('an existing user joins with their own password and can use both workspaces', async () => {
    const other = await registerCompany('Other Co');
    await invite(other.user.email);
    const { token } = lastMail(other.user.email);
    expect((await post('/invitations/lookup', { token })).body.hasAccount).toBe(true);
    await accept(token, 'not-their-password').expect(401);
    const joined = clientFor(await accept(token).expect(201));
    expect(joined.organization.name).toBe('Access Co');
    expect(joined.workspaces.map((w) => w.name).sort()).toEqual(['Access Co', 'Other Co']);
    expect(joined.permissions).toEqual(['departments.read', 'erp.tasks', 'hr.self']);
  });

  test('an unverified account cannot pre-claim an invited address', async () => {
    const email = uniqueEmail('victim');
    await post('/auth/register', { organizationName: 'Trap', name: 'Mallory', email, password: 'attacker-password' });
    await invite(email);
    await accept(lastMail(email).token).expect(201);
    await login(email, 'attacker-password').expect(401);
    const session = await login(email).expect(200);
    expect(session.body.user.name).toBe('Nia');
    expect(session.body.workspaces.map((w) => w.name)).toEqual(['Access Co']);
  });
});

describe('organization settings', () => {
  const settings = {
    name: 'Renamed Co',
    contact: { email: 'hi@example.com', phone: '+91 98765 43210', address: 'Pune', website: 'https://example.com' },
    logoUrl: '',
    settings: { timezone: 'Asia/Kolkata', currency: 'INR', workingDays: [1, 2, 3, 4, 5, 6] },
  };
  test('saves valid settings and rejects invalid ones', async () => {
    const res = await admin.put('/organizations/current', settings).expect(200);
    expect(res.body.organization).toMatchObject(settings);
    await admin.put('/organizations/current', { ...settings, name: 'Again Co' }).expect(200);
    const latest = (await admin.get('/audit-logs')).body.items[0];
    expect(latest).toMatchObject({ event: 'organization.updated', metadata: { changed: ['name'] } });
    const bad = { ...settings, logoUrl: 'javascript:alert(1)', settings: { timezone: 'Mars/Base', currency: 'ZZZZ', workingDays: [] } };
    const fields = (await admin.put('/organizations/current', bad).expect(400)).body.error.details.map((d) => d.field);
    expect(fields.sort()).toEqual(['logoUrl', 'settings.currency', 'settings.timezone', 'settings.workingDays']);
  });
});

describe('platform administration', () => {
  test('super admins manage status without access to tenant records', async () => {
    const operator = await registerCompany('Platform');
    await operator.get('/platform/organizations').expect(403);
    await User.updateOne({ email: operator.user.email }, { isSuperAdmin: true });

    const list = (await operator.get('/platform/organizations').expect(200)).body;
    const row = list.items.find((o) => o.id === admin.organization.id);
    expect(Object.keys(row).sort()).toEqual(['createdAt', 'id', 'memberCount', 'name', 'slug', 'status']);
    await operator.post('/auth/switch-organization', { organizationId: admin.organization.id }).expect(403);

    const path = `/platform/organizations/${admin.organization.id}/status`;
    await operator.patch(path, { status: 'suspended' }).expect(200);
    expect(code(await admin.get('/members'))).toBe('ORGANIZATION_SUSPENDED');
    await operator.patch(path, { status: 'active' }).expect(200);
    const { items } = (await admin.get('/audit-logs')).body;
    expect(items.slice(0, 2).map((e) => e.event)).toEqual(['organization.reactivated', 'organization.suspended']);
  });
});
