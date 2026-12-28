import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { startOfDay } from '../src/core/money.js';
import { Deal, Lead } from '../src/models/index.js';
import { addMember, connect, disconnect, registerCompany } from './helpers.js';

let admin;
let manager;
let rep;
let rival;
let outsider;
beforeAll(async () => {
  await connect();
  admin = await registerCompany('Support Co');
  manager = await addMember(admin, 'sales_manager');
  rep = await addMember(admin, 'sales_executive');
  rival = await addMember(admin, 'sales_executive');
  outsider = await registerCompany('Other Support Co');
});
afterAll(disconnect);

const code = (res) => res.body.error?.code;
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};
const newCustomer = async (who, name) => (await ok(who.post('/crm/customers', { name }), 201)).customer;
const newTicket = async (who, customerId, extra) =>
  (await ok(who.post('/crm/tickets', { subject: 'Login fails', customerId, ...extra }), 201)).ticket;

describe('support tickets', () => {
  let customer;
  beforeAll(async () => {
    customer = await newCustomer(rep, 'Ticket Client');
  });

  test('go from report to resolution and stay in the customer history', async () => {
    const ticket = await newTicket(rep, customer.id, { priority: 'high', description: 'Since Monday' });
    expect(ticket).toMatchObject({ status: 'open', priority: 'high', assignee: { id: rep.user.id }, canOpenCustomer: true });
    expect(ticket.number).toMatch(/^T-\d{4}$/);
    await ok(rep.post(`/crm/tickets/${ticket.id}/replies`, { kind: 'from_customer', body: 'Still broken' }), 201);
    await ok(rep.post(`/crm/tickets/${ticket.id}/replies`, { kind: 'to_customer', body: 'Fixed now' }), 201);
    await rep.patch(`/crm/tickets/${ticket.id}/status`, { status: 'resolved' }).expect(400);
    await ok(rep.patch(`/crm/tickets/${ticket.id}/status`, { status: 'resolved', resolution: 'Reset the cache' }));

    const detail = await ok(rep.get(`/crm/tickets/${ticket.id}`));
    expect(detail.ticket).toMatchObject({ status: 'resolved', resolution: 'Reset the cache' });
    expect(detail.ticket.resolvedAt).not.toBeNull();
    expect(detail.replies.map((r) => [r.kind, r.body])).toEqual([['from_customer', 'Still broken'], ['to_customer', 'Fixed now']]);
    expect((await ok(rep.get(`/crm/customers/${customer.id}`))).tickets).toMatchObject([{ number: ticket.number, status: 'resolved' }]);

    expect(code(await rep.post(`/crm/tickets/${ticket.id}/replies`, { kind: 'internal', body: 'x' }))).toBe('TICKET_RESOLVED');
    const reopened = await ok(rep.patch(`/crm/tickets/${ticket.id}/status`, { status: 'open' }));
    expect(reopened.ticket).toMatchObject({ status: 'open', resolution: '', resolvedAt: null });
  });

  test('assigning notifies the agent, who can work on it without opening the customer', async () => {
    const ticket = await newTicket(manager, customer.id, { assigneeId: rival.user.id });
    const [note] = (await ok(rival.get('/notifications'))).items;
    expect(note).toMatchObject({ message: `You were assigned ticket ${ticket.number}: Login fails`, link: `/app/crm/tickets/${ticket.id}` });
    expect((await ok(rival.get(`/crm/tickets/${ticket.id}`))).ticket.canOpenCustomer).toBe(false);
    await rival.get(`/crm/customers/${customer.id}`).expect(404);
    await ok(rival.post(`/crm/tickets/${ticket.id}/replies`, { kind: 'internal', body: 'On it' }), 201);
    expect(code(await rival.put(`/crm/tickets/${ticket.id}`, { subject: 'Mine', assigneeId: rep.user.id }))).toBe('CANNOT_REASSIGN');
    // The customer's owner still follows it.
    await ok(rep.get(`/crm/tickets/${ticket.id}`));
    const employee = await addMember(admin, 'employee');
    expect(code(await manager.put(`/crm/tickets/${ticket.id}`, { subject: 'Hi', assigneeId: employee.user.id }))).toBe('INVALID_OWNER');
    await employee.get('/crm/tickets').expect(403);
  });

  test.each([['a colleague without access', () => rival], ['another company', () => outsider]])('are hidden from %s', async (_label, who) => {
    const hidden = await newTicket(rep, customer.id, { subject: 'Secret issue' });
    const c = who();
    const path = `/crm/tickets/${hidden.id}`;
    const attempts = [
      c.get(path),
      c.put(path, { subject: 'Hacked' }),
      c.patch(`${path}/status`, { status: 'waiting' }),
      c.post(`${path}/replies`, { kind: 'internal', body: 'Hacked' }),
    ];
    expect((await Promise.all(attempts)).map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(code(await c.post('/crm/tickets', { subject: 'Hacked', customerId: customer.id }))).toBe('INVALID_CUSTOMER');
    expect(JSON.stringify(await ok(c.get('/crm/tickets?q=secret')))).not.toContain('Secret issue');
  });

  test('numbers are unique under load and customers with tickets are kept', async () => {
    const made = await Promise.all(Array.from({ length: 5 }, () => newTicket(rep, customer.id)));
    expect(new Set(made.map((t) => t.number)).size).toBe(5);
    expect(code(await rep.delete(`/crm/customers/${customer.id}`))).toBe('CUSTOMER_HAS_TICKETS');
  });

  test('lists filter by status, priority and person', async () => {
    const agent = await addMember(admin, 'sales_executive');
    const client = await newCustomer(agent, 'Filter Client');
    const urgent = await newTicket(agent, client.id, { priority: 'urgent' });
    const done = await newTicket(agent, client.id);
    await ok(agent.patch(`/crm/tickets/${done.id}/status`, { status: 'resolved', resolution: 'Done' }));
    const ids = async (query) => (await ok(agent.get(`/crm/tickets?${query}`))).items.map((t) => t.id);
    expect(await ids('status=unresolved')).toEqual([urgent.id]);
    expect(await ids('status=resolved')).toEqual([done.id]);
    expect(await ids('priority=urgent&who=me')).toEqual([urgent.id]);
    expect((await ok(agent.get('/dashboard'))).sales.openTickets).toBe(1);
  });
});

describe('sales report', () => {
  const inOrg = (fn) => runInTenant(admin.organization.id, fn);
  const report = (who, query = 'from=2025-01-01&to=2025-03-31') => who.get(`/crm/reports/sales?${query}`);
  let seller;

  beforeAll(async () => {
    seller = await addMember(admin, 'sales_executive');
    const customer = await newCustomer(seller, 'Report Client');
    const base = { ownerId: seller.user.id, currency: 'INR' };
    const deal = (title, stage, amount, closedAt, extra) => ({
      ...base, title, stage, amount, closedAt, customerId: customer.id, probability: 50, ...extra,
    });
    await inOrg(async () => {
      await Lead.create({ ...base, name: 'A', source: 'Website', status: 'converted', createdAt: '2025-01-10T06:00:00Z' });
      await Lead.create({ ...base, name: 'B', source: 'website', createdAt: '2025-02-10T06:00:00Z' });
      await Lead.create({ ...base, name: 'C', source: 'Referral', createdAt: '2025-02-11T06:00:00Z' });
      await Lead.create({ ...base, name: 'Outside', source: 'Referral', createdAt: '2024-12-01T06:00:00Z' });
      await Deal.create(deal('Jan', 'won', 1000, '2025-01-15T06:00:00Z'));
      // 1 February in Kolkata, still 31 January in UTC.
      await Deal.create(deal('Feb by local time', 'won', 2001, '2025-01-31T19:00:00Z'));
      await Deal.create(deal('Dollars', 'won', 500, '2025-03-01T06:00:00Z', { currency: 'USD' }));
      await Deal.create(deal('Lost', 'lost', 9999, '2025-03-02T06:00:00Z'));
      // 1 April in Kolkata, so outside the period although it is 31 March in UTC.
      await Deal.create(deal('April by local time', 'won', 7777, '2025-03-31T19:00:00Z'));
      await Deal.create(deal('Open', 'proposal', 301, null));
      await Deal.create({ ...deal('Rival win', 'won', 40, '2025-01-20T06:00:00Z'), ownerId: rival.user.id });
    });
  });

  test('adds up correctly and never mixes currencies', async () => {
    const r = await ok(report(seller));
    expect(r.leads).toEqual({ added: 3, converted: 1, conversionRate: 33 });
    expect(r.deals).toEqual({
      won: 3,
      lost: 1,
      winRate: 75,
      wonValue: [{ currency: 'INR', amount: 3001 }, { currency: 'USD', amount: 500 }],
      averageWon: [{ currency: 'INR', amount: 1501 }, { currency: 'USD', amount: 500 }],
    });
    expect(r.pipeline).toEqual({ open: 1, value: [{ currency: 'INR', amount: 301 }], expected: [{ currency: 'INR', amount: 151 }] });
    expect(r.months).toEqual([
      { month: '2025-01', wonValue: [{ currency: 'INR', amount: 1000, count: 1 }] },
      { month: '2025-02', wonValue: [{ currency: 'INR', amount: 2001, count: 1 }] },
      { month: '2025-03', wonValue: [{ currency: 'USD', amount: 500, count: 1 }] },
    ]);
    expect(r.sources).toMatchObject([{ leads: 2, converted: 1, conversionRate: 50 }, { source: 'Referral', leads: 1, converted: 0 }]);
  });

  test('matches the individual deals behind it', async () => {
    const r = await ok(report(manager));
    const deals = await inOrg(() =>
      Deal.find({ stage: 'won', currency: 'INR', closedAt: { $gte: '2024-12-31T18:30:00Z', $lt: '2025-03-31T18:30:00Z' } }),
    );
    const total = deals.reduce((n, d) => n + d.amount, 0);
    const inr = (rows) => rows.find((x) => x.currency === 'INR')?.amount ?? 0;
    expect(inr(r.deals.wonValue)).toBe(total);
    expect(r.months.reduce((n, m) => n + inr(m.wonValue), 0)).toBe(total);
    expect(r.team.reduce((n, m) => n + inr(m.wonValue), 0)).toBe(total);
  });

  test('executives see their own figures, managers see the team', async () => {
    expect((await ok(report(seller))).team.map((t) => t.id)).toEqual([seller.user.id]);
    expect((await ok(report(seller, `from=2025-01-01&to=2025-03-31&ownerId=${rival.user.id}`))).deals.won).toBe(0);
    expect((await ok(report(manager))).team.map((t) => t.id)).toEqual([seller.user.id, rival.user.id]);
    expect((await ok(report(manager, `from=2025-01-01&to=2025-03-31&ownerId=${rival.user.id}`))).deals.won).toBe(1);
    expect((await ok(report(outsider))).deals).toEqual({ won: 0, lost: 0, winRate: null, wonValue: [], averageWon: [] });
  });

  test('a reopened deal leaves the report', async () => {
    const wins = async () => (await ok(report(rival))).deals.won;
    expect(await wins()).toBe(1);
    const { id } = await inOrg(() => Deal.findOne({ title: 'Rival win' }));
    await ok(rival.patch(`/crm/deals/${id}/stage`, { stage: 'negotiation' }));
    expect(await wins()).toBe(0);
  });

  test('rejects invalid periods', async () => {
    for (const q of ['from=2025-03-01&to=2025-01-01', 'from=2025-02-30&to=2025-03-01', 'from=2000-01-01&to=2025-01-01', '']) {
      await report(seller, q).expect(400);
    }
  });

  test('days start at local midnight, also around clock changes', () => {
    const at = (date, zone) => startOfDay(date, zone).toISOString();
    expect(at('2025-01-01', 'Asia/Kolkata')).toBe('2024-12-31T18:30:00.000Z');
    expect(at('2025-03-30', 'Europe/Berlin')).toBe('2025-03-29T23:00:00.000Z');
    expect(at('2025-03-31', 'Europe/Berlin')).toBe('2025-03-30T22:00:00.000Z');
    expect(at('2025-11-02', 'America/New_York')).toBe('2025-11-02T04:00:00.000Z');
    expect(at('2025-11-03', 'America/New_York')).toBe('2025-11-03T05:00:00.000Z');
  });
});
