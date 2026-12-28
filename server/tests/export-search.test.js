import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { cell, decimal } from '../src/core/csv.js';
import { addMember, connect, disconnect, registerCompany } from './helpers.js';

let admin; let rep; let other; let mine; let hidden;
beforeAll(async () => {
  await connect();
  admin = await registerCompany('Export Co');
  rep = await addMember(admin, 'sales_executive');
  other = await registerCompany('Elsewhere');
  mine = (await rep.post('/crm/leads', { name: 'Zephyr Mine', company: '=HYPERLINK("http://bad")', budget: 123_45 }).expect(201)).body.lead;
  hidden = (await admin.post('/crm/leads', { name: 'Zephyr Hidden', company: 'Å, "quoted"\nline' }).expect(201)).body.lead;
});
afterAll(disconnect);

const titles = (res) => res.body.groups.flatMap((g) => g.items.map((i) => i.title)).sort();

describe('CSV', () => {
  test('cells cannot run as formulas or break out of their column', () => {
    expect(['=1+1', '+1 555', '-2+3', '@x', '\tx'].map(cell)).toEqual(["'=1+1", "'+1 555", "'-2+3", "'@x", "'\tx"]);
    expect(cell('-12.50')).toBe('-12.50');
    expect(cell('a "b", c')).toBe('"a ""b"", c"');
    expect([cell(null), cell(undefined), cell(0)]).toEqual(['', '', '0']);
  });
  test('amounts are exact decimals in any currency', () => {
    expect([decimal(5, 'INR'), decimal(-12345, 'INR'), decimal(500, 'JPY'), decimal(1234, 'KWD'), decimal(null, 'INR')]).toEqual(['0.05', '-123.45', '500', '1.234', '']);
  });
  test('holds every matching row, needs permission, and is audited', async () => {
    const res = await admin.get('/crm/leads?format=csv&limit=1').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="leads-/);
    expect(res.text).toContain('Zephyr Hidden,"Å, ""quoted""\nline"');
    expect(res.text).toContain(`Zephyr Mine,"'=HYPERLINK(""http://bad"")"`);
    expect(res.text).toContain('123.45,INR');
    expect((await rep.get('/crm/leads?format=csv')).body.error.code).toBe('CANNOT_EXPORT');
    const log = (await admin.get('/audit-logs?area=data')).body;
    expect(log.items.map((e) => e.metadata.name)).toEqual(['leads, 2 rows']);
  });
  test.each(['/crm/leads', '/crm/deals', '/crm/customers', '/crm/contacts', '/crm/tickets', '/erp/invoices', '/erp/payments', '/erp/expenses', '/hr/employees', '/audit-logs'])(
    '%s never contains another company',
    async (path) => {
      const res = await other.get(`${path}?format=csv`).expect(200);
      expect(res.text).not.toMatch(/Zephyr|Export Co/);
      expect(res.text.startsWith('\uFEFF')).toBe(true);
    },
  );
});

describe('search', () => {
  test('finds only what the caller can open', async () => {
    expect(titles(await admin.get('/search?q=zephyr'))).toEqual(['Zephyr Hidden', 'Zephyr Mine']);
    expect(titles(await rep.get('/search?q=zephyr'))).toEqual(['Zephyr Mine']);
    expect(titles(await other.get('/search?q=zephyr'))).toEqual([]);
    const employee = await addMember(admin, 'employee');
    expect(titles(await employee.get('/search?q=zephyr'))).toEqual([]);
  });
  test('treats special characters as text and needs two of them', async () => {
    expect(titles(await admin.get('/search?q=.*'))).toEqual([]);
    await admin.get('/search?q=z').expect(400);
  });
  test('links to pages that exist for the record', async () => {
    const { groups } = (await admin.get('/search?q=zephyr%20mine')).body;
    expect(groups).toEqual([{ label: 'Leads', items: [{ id: mine.id, title: 'Zephyr Mine', detail: '=HYPERLINK("http://bad")', link: `/app/crm/leads/${mine.id}` }] }]);
    expect(hidden.id).not.toBe(mine.id);
  });
});

test('the audit log filters by area, person and day', async () => {
  const { areas, actors } = (await admin.get('/audit-logs/filters')).body;
  expect(areas).toEqual(expect.arrayContaining(['lead', 'organization', 'invitation']));
  const repId = actors.find((a) => a.id === rep.user.id).id;
  const own = (await admin.get(`/audit-logs?actorId=${repId}&area=lead`)).body;
  expect(own.items.map((e) => e.metadata.name)).toEqual(['Zephyr Mine']);
  expect((await admin.get('/audit-logs?to=2020-01-01')).body.total).toBe(0);
  await rep.get('/audit-logs/filters').expect(403);
});
