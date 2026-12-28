import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import mongoose from 'mongoose';
import { runInTenant, runUnscoped } from '../src/core/context.js';
import { TenantScopeError } from '../src/core/tenant-plugin.js';
import { AuditLog, Department, Membership, Organization } from '../src/models/index.js';
import { addMember, connect, disconnect, memberIdOf, registerCompany, roleId } from './helpers.js';

let a;
let b;
beforeAll(async () => {
  await connect();
  a = await registerCompany('Company A');
  b = await registerCompany('Company B');
});
afterAll(disconnect);

describe('API isolation between two companies', () => {
  test('lists contain only the caller’s records', async () => {
    await b.post('/departments', { name: 'B secret' }).expect(201);
    for (const path of ['/members', '/roles', '/departments', '/invitations', '/notifications', '/audit-logs']) {
      const text = JSON.stringify((await a.get(path).expect(200)).body);
      expect(text).not.toContain('B secret');
      expect(text).not.toContain(b.user.email);
      expect(text).not.toContain(b.organization.id);
    }
    expect((await a.get('/dashboard')).body.metrics).toEqual({ activeMembers: 1, pendingInvitations: 0, departments: 0 });
  });

  test('known IDs of another company cannot be edited or deleted', async () => {
    const department = (await b.post('/departments', { name: 'Target' })).body.department;
    const role = (await b.post('/roles', { name: 'Target role', permissions: [] })).body.role;
    const member = await addMember(b, 'employee');
    const memberId = await memberIdOf(b, member);
    await b.post('/invitations', { email: 'x@example.com', roleId: await roleId(b, 'employee') }).expect(201);
    const invitation = (await b.get('/invitations')).body.items[0];

    await a.put(`/departments/${department.id}`, { name: 'Hacked' }).expect(404);
    await a.delete(`/departments/${department.id}`).expect(404);
    await a.put(`/roles/${role.id}`, { name: 'Hacked', permissions: [] }).expect(404);
    await a.delete(`/roles/${role.id}`).expect(404);
    await a.patch(`/members/${memberId}`, { status: 'inactive' }).expect(404);
    await a.delete(`/invitations/${invitation.id}`).expect(404);
    await a.post(`/invitations/${invitation.id}/resend`).expect(404);

    expect(JSON.stringify((await b.get('/departments')).body)).toContain('Target');
    await member.get('/departments').expect(200);
  });

  test('references to another company’s records are rejected', async () => {
    const department = (await b.post('/departments', { name: 'Ref' })).body.department;
    const foreignRole = await roleId(b, 'employee');
    const ownRole = await roleId(a, 'employee');
    const bMember = (await b.get('/members')).body.items[0].id;
    const aMember = await memberIdOf(a, await addMember(a, 'employee'));
    const code = async (req) => (await req.expect(400)).body.error.code;

    expect(await code(a.post('/invitations', { email: 'y@example.com', roleId: foreignRole }))).toBe('INVALID_ROLE');
    expect(
      await code(a.post('/invitations', { email: 'y@example.com', roleId: ownRole, departmentId: department.id })),
    ).toBe('INVALID_DEPARTMENT');
    expect(await code(a.post('/departments', { name: 'Mine', managerId: bMember }))).toBe('INVALID_MANAGER');
    expect(await code(a.patch(`/members/${aMember}`, { roleId: foreignRole }))).toBe('INVALID_ROLE');
    expect(await code(a.patch(`/members/${aMember}`, { departmentId: department.id }))).toBe('INVALID_DEPARTMENT');
  });

  test('a client-supplied organization ID is ignored', async () => {
    await a.post('/departments', { name: 'Injected', organizationId: b.organization.id }).expect(201);
    const inB = await runInTenant(b.organization.id, () => Department.countDocuments({ name: 'Injected' }));
    const inA = await runInTenant(a.organization.id, () => Department.countDocuments({ name: 'Injected' }));
    expect([inA, inB]).toEqual([1, 0]);
  });

  test('users can switch only to workspaces they belong to', async () => {
    await a.post('/auth/switch-organization', { organizationId: b.organization.id }).expect(403);
    const second = (await a.post('/organizations', { name: 'Second A' }).expect(201)).body.organization;
    const res = await a.post('/auth/switch-organization', { organizationId: second.id }).expect(200);
    expect(res.body.organization.name).toBe('Second A');
    // The older token still acts on the organization it was issued for.
    expect((await a.get('/organizations/current')).body.organization.name).toBe('Company A');
  });

  test('a suspended company loses access while others keep it', async () => {
    const c = await registerCompany('Company C');
    await Organization.updateOne({ _id: c.organization.id }, { status: 'suspended' });
    expect((await c.get('/members').expect(403)).body.error.code).toBe('ORGANIZATION_SUSPENDED');
    await a.get('/members').expect(200);
  });
});

describe('tenant plugin', () => {
  const inA = (fn) => runInTenant(a.organization.id, fn);
  const inB = (fn) => runInTenant(b.organization.id, fn);
  let foreign;
  beforeAll(async () => {
    foreign = await inB(() => Department.create({ name: 'Plugin target' }));
  });
  const survives = async () => expect(await inB(() => Department.findById(foreign._id))).toMatchObject({ name: 'Plugin target' });

  test('refuses to run without an organization context', async () => {
    await expect(Department.find()).rejects.toThrow(TenantScopeError);
    await expect(Department.create({ name: 'Orphan' })).rejects.toThrow(TenantScopeError);
    await expect(Department.aggregate([{ $match: {} }])).rejects.toThrow(TenantScopeError);
    await expect(Department.updateMany({}, { name: 'x' })).rejects.toThrow(TenantScopeError);
  });

  test('scopes every kind of read, even with hostile filters', async () => {
    const _id = foreign._id;
    const hostile = { $or: [{ _id }, { organizationId: b.organization.id }] };
    expect(await inA(() => Department.findById(_id))).toBeNull();
    expect(await inA(() => Department.find(hostile))).toEqual([]);
    expect(await inA(() => Department.find({ organizationId: b.organization.id }))).toEqual([]);
    expect(await inA(() => Department.countDocuments({ _id }))).toBe(0);
    expect(await inA(() => Department.exists({ _id }))).toBeNull();
    expect(await inA(() => Department.distinct('name', { _id }))).toEqual([]);
    expect(await inA(() => Department.aggregate([{ $match: { _id } }]))).toEqual([]);
    const streamed = await inA(async () => {
      const rows = [];
      for await (const d of Department.find({ _id }).cursor()) rows.push(d);
      return rows;
    });
    expect(streamed).toEqual([]);
  });

  test('scopes every kind of write', async () => {
    const _id = foreign._id;
    await inA(() => Department.updateOne({ _id }, { name: 'x' }));
    await inA(() => Department.updateMany({ _id }, { name: 'x' }));
    await inA(() => Department.findOneAndUpdate({ _id }, { name: 'x' }));
    await inA(() => Department.deleteOne({ _id }));
    await inA(() => Department.deleteMany({ _id }));
    await inA(() => Department.findOneAndDelete({ _id }));
    await survives();
    await expect(inA(async () => { foreign.name = 'x'; await foreign.save(); })).rejects.toThrow(TenantScopeError);
    await inA(() => foreign.deleteOne());
    foreign = await inB(() => Department.findById(_id));
    await survives();
  });

  test('refuses to move records or plant them in another organization', async () => {
    const other = b.organization.id;
    const own = await inA(() => Department.create({ name: 'Own' }));
    const { _id } = own;
    for (const update of [
      { organizationId: other },
      { $set: { organizationId: other } },
      { $unset: { organizationId: 1 } },
      { $rename: { name: 'organizationId' } },
    ]) {
      await inA(() => Department.updateOne({ _id }, update)).catch(() => {});
      expect(await inA(() => Department.exists({ _id }))).not.toBeNull();
    }
    await expect(inA(() => Department.create({ name: 'Plant', organizationId: other }))).rejects.toThrow(TenantScopeError);
    await expect(inA(() => Department.insertMany([{ name: 'Plant', organizationId: other }]))).rejects.toThrow(TenantScopeError);
    await expect(
      inA(() => Department.insertMany([{ name: 'Plant', organizationId: other }], { lean: true })),
    ).rejects.toThrow(TenantScopeError);
    expect(await inB(() => Department.countDocuments({ name: 'Plant' }))).toBe(0);
  });

  test('upserts are created in the current organization', async () => {
    await inA(() => Department.updateOne({ name: 'Upserted' }, { name: 'Upserted' }, { upsert: true }));
    expect(await inA(() => Department.countDocuments({ name: 'Upserted' }))).toBe(1);
    expect(await inB(() => Department.countDocuments({ name: 'Upserted' }))).toBe(0);
  });

  test('blocks operations it cannot scope', async () => {
    const lookup = [{ $facet: { x: [{ $lookup: { from: 'users', pipeline: [], as: 'u' } }] } }];
    await expect(inA(() => Department.aggregate(lookup))).rejects.toThrow(TenantScopeError);
    await expect(inA(() => Department.estimatedDocumentCount())).rejects.toThrow(TenantScopeError);
    await expect(inA(() => Department.replaceOne({}, { name: 'x' }))).rejects.toThrow(TenantScopeError);
    await expect(
      inA(() => Department.bulkWrite([{ deleteMany: { filter: {} } }])),
    ).rejects.toThrow(TenantScopeError);
  });

  test('populate does not cross organizations', async () => {
    const own = await inA(() => Membership.findOne());
    await mongoose.connection.collection('memberships').updateOne({ _id: own._id }, { $set: { departmentId: foreign._id } });
    const populated = await inA(() => Membership.findById(own._id).populate('departmentId'));
    expect(populated.departmentId).toBeNull();
  });

  test('concurrent requests keep separate contexts', async () => {
    const names = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        (i % 2 ? inA : inB)(async () => {
          const rows = await Membership.find();
          return rows.every((r) => String(r.organizationId) === (i % 2 ? a : b).organization.id);
        }),
      ),
    );
    expect(names.every(Boolean)).toBe(true);
  });

  test('the audit log is append-only', async () => {
    await expect(inA(() => AuditLog.deleteMany({}))).rejects.toThrow(/append-only/);
    await expect(inA(() => AuditLog.updateMany({}, { event: 'x' }))).rejects.toThrow(/append-only/);
  });

  test('unscoped access is explicit', async () => {
    const organizations = await runUnscoped(() => Membership.distinct('organizationId'));
    expect(organizations.length).toBeGreaterThan(1);
  });
});
