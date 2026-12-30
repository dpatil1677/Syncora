import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { runInTenant } from '../src/core/context.js';
import { addDays, formatMoney, todayIn } from '../src/core/money.js';
import { Activity, Customer, Deal, Organization, Quotation } from '../src/models/index.js';
import { renderDocument } from '../src/core/document-pdf.js';
import { calculateTotals } from '../src/core/line-items.js';
import { sendDueReminders } from '../src/modules/crm/reminders.js';
import { addMember, connect, disconnect, lastMail, memberIdOf, registerCompany } from './helpers.js';

let admin;
let manager;
let rep;
let rival; // another sales executive in the same company
let outsider; // admin of another company
beforeAll(async () => {
  await connect();
  admin = await registerCompany('Sales Co');
  manager = await addMember(admin, 'sales_manager');
  rep = await addMember(admin, 'sales_executive');
  rival = await addMember(admin, 'sales_executive');
  outsider = await registerCompany('Outsider Co');
});
afterAll(disconnect);

const code = (res) => res.body.error?.code;
const far = '2099-12-31';
const items = [{ description: 'Website', quantity: 1, unitPrice: 5_000_000, taxRate: 18 }];
const inSales = (fn) => runInTenant(admin.organization.id, fn);
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};

const newLead = async (who = rep, extra = {}) =>
  (await ok(who.post('/crm/leads', { name: 'Meera', company: 'Lotus Cafe', email: 'meera@lotus.example', ...extra }), 201)).lead;
const newLeadDeal = async (who = rep, extra) => {
  const lead = await newLead(who, extra);
  const { dealId } = await ok(who.post(`/crm/leads/${lead.id}/convert`, { title: 'Website', amount: 4_000_000 }), 201);
  return { lead, dealId };
};
const newQuotation = async (who, dealId, extra = {}) =>
  (await ok(who.post('/crm/quotations', { dealId, items, validUntil: far, ...extra }), 201)).quotation;
const stage = (who, id, body) => who.patch(`/crm/deals/${id}/stage`, body);

describe('from inquiry to customer', () => {
  test('a lead becomes a won deal with an accepted quotation and a customer', async () => {
    const lead = await newLead(rep, { budget: 5_000_000, phone: '+91 98765 43210' });
    expect(lead).toMatchObject({ status: 'new', currency: 'INR', owner: { name: 'New Member' } });
    await ok(rep.post('/crm/activities', { type: 'note', subject: 'Wants a menu page', leadId: lead.id }), 201);

    const { dealId } = await ok(rep.post(`/crm/leads/${lead.id}/convert`, { title: 'Lotus website', amount: 1 }), 201);
    const quotation = await newQuotation(rep, dealId);
    expect(quotation).toMatchObject({ status: 'draft', subtotal: 5_000_000, tax: 900_000, total: 5_900_000 });

    const sent = await ok(rep.post(`/crm/quotations/${quotation.id}/send`, { email: 'meera@lotus.example' }));
    expect(sent).toMatchObject({ emailed: true, quotation: { status: 'sent', recipient: 'Lotus Cafe' } });
    const mail = lastMail('meera@lotus.example');
    expect(mail.replyTo).toBe(rep.user.email);
    expect(mail.attachments[0].content.subarray(0, 5).toString()).toBe('%PDF-');

    await ok(rep.post(`/crm/quotations/${quotation.id}/decision`, { status: 'accepted' }));
    const { deal } = await ok(stage(rep, dealId, { stage: 'won' }));
    expect(deal).toMatchObject({ stage: 'won', probability: 100, amount: 5_900_000, customer: { name: 'Lotus Cafe' } });

    const history = await ok(rep.get(`/crm/customers/${deal.customer.id}`));
    expect(history.contacts).toMatchObject([{ name: 'Meera', phone: '+91 98765 43210' }]);
    expect(history.deals).toMatchObject([{ title: 'Lotus website', stage: 'won' }]);
    expect(history.quotations).toMatchObject([{ number: quotation.number, status: 'accepted' }]);
    const timeline = await ok(rep.get(`/crm/activities?customerId=${deal.customer.id}`));
    expect(timeline.items.map((a) => a.subject)).toEqual(['Wants a menu page']);
  });

  test('converting a lead twice at once creates one deal', async () => {
    const lead = await newLead();
    const convert = () => rep.post(`/crm/leads/${lead.id}/convert`, { title: 'Twice', amount: 100 });
    const results = await Promise.all([convert(), convert(), convert()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await inSales(() => Deal.countDocuments({ title: 'Twice' }))).toBe(1);
    expect(code(await rep.put(`/crm/leads/${lead.id}`, { name: 'Changed' }))).toBe('LEAD_CONVERTED');
    expect(code(await rep.delete(`/crm/leads/${lead.id}`))).toBe('LEAD_CONVERTED');
  });

  test('winning twice at once creates one customer', async () => {
    const { dealId } = await newLeadDeal(rep, { company: 'Once Only' });
    const results = await Promise.all([1, 2, 3].map(() => stage(rep, dealId, { stage: 'won' })));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await inSales(() => Customer.countDocuments({ name: 'Once Only' }))).toBe(1);
  });

  test('a won deal can link an existing customer instead', async () => {
    const { customer } = await ok(rep.post('/crm/customers', { name: 'Existing Ltd' }), 201);
    const { dealId } = await newLeadDeal(rep, { company: 'Existing Limited' });
    const { deal } = await ok(stage(rep, dealId, { stage: 'won', customerId: customer.id }));
    expect(deal.customer.id).toBe(customer.id);
    expect(await inSales(() => Customer.countDocuments({ name: 'Existing Limited' }))).toBe(0);
  });

  test('lost deals need a reason, and closed deals must be reopened first', async () => {
    const { dealId } = await newLeadDeal();
    await stage(rep, dealId, { stage: 'lost' }).expect(400);
    const { deal } = await ok(stage(rep, dealId, { stage: 'lost', lostReason: 'Budget' }));
    expect(deal).toMatchObject({ stage: 'lost', probability: 0, lostReason: 'Budget' });
    expect(code(await stage(rep, dealId, { stage: 'won' }))).toBe('DEAL_CLOSED');
    expect(code(await rep.put(`/crm/deals/${dealId}`, { title: 'New', amount: 1, probability: 5 }))).toBe('DEAL_CLOSED');
    expect(code(await rep.post('/crm/quotations', { dealId, items, validUntil: far }))).toBe('DEAL_CLOSED');
    const reopened = await ok(stage(rep, dealId, { stage: 'negotiation' }));
    expect(reopened.deal).toMatchObject({ stage: 'negotiation', lostReason: '', closedAt: null });
  });
});

describe('quotations', () => {
  test('totals are exact and rounded per line', () => {
    const line = (quantity, unitPrice, taxRate) => ({ description: 'x', quantity, unitPrice, taxRate });
    expect(calculateTotals([line(3, 3333, 18), line(0.07, 100, 0), line(1.15, 100, 2.5)])).toMatchObject({
      items: [{ amount: 9999 }, { amount: 7 }, { amount: 115 }],
      subtotal: 10121,
      tax: 1800 + 3,
      total: 11924,
    });
    expect(calculateTotals([line(1000, 1e10, 18)]).total).toBe(11_800_000_000_000);
    expect(formatMoney(5_000_000, 'INR')).toBe('INR 50,000.00');
    expect(formatMoney(5000, 'JPY')).toBe('JPY 5,000');
  });

  test('client-supplied totals are ignored and bad values are rejected', async () => {
    const { dealId } = await newLeadDeal();
    const quotation = await newQuotation(rep, dealId, { total: 1, subtotal: 1, status: 'accepted', number: 'X' });
    expect(quotation).toMatchObject({ total: 5_900_000, status: 'draft' });
    expect(quotation.number).toMatch(/^Q-\d{4}$/);
    const bad = [
      { items: [] },
      { items: [{ ...items[0], quantity: -1 }] },
      { items: [{ ...items[0], quantity: 1.005 }] },
      { items: [{ ...items[0], unitPrice: 10.5 }] },
      { items: [{ ...items[0], taxRate: 101 }] },
      { items: [{ ...items[0], quantity: 100_000, unitPrice: 1e10 }] },
      { validUntil: '2020-01-01' },
      { validUntil: '2099-02-30' },
    ];
    for (const change of bad) {
      const res = await rep.post('/crm/quotations', { dealId, items, validUntil: far, ...change });
      expect([res.status, code(res)]).toEqual([400, 'VALIDATION_FAILED']);
    }
  });

  test('numbers stay unique when created at the same time, and separate per company', async () => {
    const { dealId } = await newLeadDeal();
    const made = await Promise.all(Array.from({ length: 6 }, () => newQuotation(rep, dealId)));
    expect(new Set(made.map((q) => q.number)).size).toBe(6);
    const { customer } = await ok(outsider.post('/crm/customers', { name: 'Their client' }), 201);
    const { deal } = await ok(outsider.post('/crm/deals', { title: 'Theirs', amount: 1, customerId: customer.id }), 201);
    expect((await newQuotation(outsider, deal.id)).number).toBe('Q-0001');
  });

  test('a sent quotation is frozen, and changes need a revision', async () => {
    const { customer } = await ok(rep.post('/crm/customers', { name: 'Before Rename' }), 201);
    const { deal } = await ok(rep.post('/crm/deals', { title: 'Frozen', amount: 1, customerId: customer.id }), 201);
    const { id } = await newQuotation(rep, deal.id);
    expect(code(await rep.post(`/crm/quotations/${id}/decision`, { status: 'accepted' }))).toBe('NOT_SENT');
    expect((await ok(rep.post(`/crm/quotations/${id}/send`, {}))).emailed).toBeNull();
    expect(code(await rep.put(`/crm/quotations/${id}`, { items, validUntil: far }))).toBe('QUOTATION_LOCKED');
    expect(code(await rep.delete(`/crm/quotations/${id}`))).toBe('QUOTATION_LOCKED');
    await ok(rep.put(`/crm/customers/${customer.id}`, { name: 'After Rename' }));
    expect((await ok(rep.get(`/crm/quotations/${id}`))).quotation.recipient).toBe('Before Rename');

    const revision = (await ok(rep.post(`/crm/quotations/${id}/revise`), 201)).quotation;
    expect(revision).toMatchObject({ status: 'draft', total: 5_900_000 });
    expect(revision.number).not.toBe((await ok(rep.get(`/crm/quotations/${id}`))).quotation.number);
    await rep.delete(`/crm/quotations/${revision.id}`).expect(204);
  });

  test('only one quotation per deal can be accepted, even at the same time', async () => {
    const { dealId } = await newLeadDeal();
    const [a, b] = [await newQuotation(rep, dealId), await newQuotation(rep, dealId)];
    for (const q of [a, b]) await ok(rep.post(`/crm/quotations/${q.id}/send`, {}));
    const accept = (q) => rep.post(`/crm/quotations/${q.id}/decision`, { status: 'accepted' });
    const results = await Promise.all([accept(a), accept(b)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await inSales(() => Quotation.countDocuments({ dealId, status: 'accepted' }))).toBe(1);
  });

  test('downloads a PDF, including long documents and Devanagari text', async () => {
    const { dealId } = await newLeadDeal(rep, { company: 'कमल कैफ़े' });
    const { id, number } = await newQuotation(rep, dealId);
    const res = await rep.get(`/crm/quotations/${id}/pdf`).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain(`${number}.pdf`);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');

    const many = Array.from({ length: 50 }, (_, i) => ({
      description: `Item ${i + 1}: design and development of a page with a long description that wraps`,
      quantity: 1.5, unitPrice: 123_456, taxRate: 18,
    }));
    const pdf = await renderDocument({
      title: 'Quotation',
      recipientLabel: 'Prepared for',
      document: { number: 'Q-0042', status: 'sent', currency: 'INR', validUntil: far, notes: 'Payment within 15 days.\n'.repeat(12), ...calculateTotals(many) },
      issuer: { name: 'Aster Digital', address: 'FC Road, Pune', email: 'hello@aster.example' },
      recipient: { name: 'कमल कैफ़े', email: 'kamal@example.com' },
      dates: { Date: '2026-12-28', 'Valid until': far },
    });
    const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g).length;
    expect(pages).toBeGreaterThan(1);
    expect(pages).toBeLessThan(6);
    if (process.env.PDF_SAMPLE) writeFileSync(process.env.PDF_SAMPLE, pdf);
  });
});

describe('access', () => {
  let lead;
  let deal;
  let customer;
  let contact;
  let quotation;
  let activity;
  beforeAll(async () => {
    lead = await newLead(rep, { name: 'Private lead', company: 'Private Co' });
    ({ customer } = await ok(rep.post('/crm/customers', { name: 'Private customer' }), 201));
    ({ contact } = await ok(rep.post(`/crm/customers/${customer.id}/contacts`, { name: 'Private contact' }), 201));
    ({ deal } = await ok(rep.post('/crm/deals', { title: 'Private deal', amount: 500, customerId: customer.id }), 201));
    quotation = await newQuotation(rep, deal.id);
    ({ activity } = await ok(
      rep.post('/crm/activities', { type: 'call', subject: 'Private call', dueAt: '2030-01-01T10:00:00Z', dealId: deal.id }),
      201,
    ));
  });

  test.each([['a colleague without the assignment', () => rival], ['another company', () => outsider]])(
    'hides every record from %s',
    async (_label, who) => {
      const c = who();
      const settings = { name: 'Hacked', title: 'Hacked', amount: 1, probability: 1 };
      const attempts = [
        c.get(`/crm/leads/${lead.id}`),
        c.put(`/crm/leads/${lead.id}`, settings),
        c.delete(`/crm/leads/${lead.id}`),
        c.post(`/crm/leads/${lead.id}/convert`, settings),
        c.get(`/crm/customers/${customer.id}`),
        c.put(`/crm/customers/${customer.id}`, settings),
        c.delete(`/crm/customers/${customer.id}`),
        c.post(`/crm/customers/${customer.id}/contacts`, settings),
        c.put(`/crm/contacts/${contact.id}`, settings),
        c.delete(`/crm/contacts/${contact.id}`),
        c.get(`/crm/deals/${deal.id}`),
        c.put(`/crm/deals/${deal.id}`, settings),
        c.patch(`/crm/deals/${deal.id}/stage`, { stage: 'won' }),
        c.get(`/crm/quotations/${quotation.id}`),
        c.get(`/crm/quotations/${quotation.id}/pdf`),
        c.put(`/crm/quotations/${quotation.id}`, { items, validUntil: far }),
        c.delete(`/crm/quotations/${quotation.id}`),
        c.post(`/crm/quotations/${quotation.id}/send`, {}),
        c.post(`/crm/quotations/${quotation.id}/decision`, { status: 'rejected' }),
        c.post(`/crm/quotations/${quotation.id}/revise`),
        c.get(`/crm/quotations?dealId=${deal.id}`),
        c.post('/crm/quotations', { dealId: deal.id, items, validUntil: far }),
        c.put(`/crm/activities/${activity.id}`, { type: 'note', subject: 'Hacked' }),
        c.patch(`/crm/activities/${activity.id}/completion`, { completed: true }),
        c.delete(`/crm/activities/${activity.id}`),
        c.get(`/crm/activities?dealId=${deal.id}`),
        c.get(`/crm/activities?customerId=${customer.id}`),
        c.post('/crm/activities', { type: 'note', subject: 'Hacked', leadId: lead.id }),
      ];
      const statuses = (await Promise.all(attempts)).map((r) => r.status);
      expect(statuses).toEqual(attempts.map(() => 404));
      expect(code(await c.post('/crm/deals', { ...settings, customerId: customer.id }))).toBe('INVALID_CUSTOMER');

      for (const path of ['leads?q=private', 'customers', 'contacts', 'deals', 'activities?who=everyone', 'quotations']) {
        const text = JSON.stringify(await ok(c.get(`/crm/${path}`)));
        expect(text).not.toContain('Private');
        expect(text).not.toContain(quotation.id);
      }
      expect(JSON.stringify(await ok(rep.get(`/crm/deals/${deal.id}`)))).toContain('Private deal');
    },
  );

  test('a manager sees everything and reassigning moves access and open work', async () => {
    const { lead: moved } = await ok(manager.get(`/crm/leads/${lead.id}`));
    await ok(rep.post('/crm/activities', { type: 'call', subject: 'Handover', dueAt: '2030-01-01T10:00:00Z', leadId: lead.id }), 201);
    const body = { name: moved.name, company: moved.company };
    expect(code(await rep.put(`/crm/leads/${lead.id}`, { ...body, ownerId: rival.user.id }))).toBe('CANNOT_REASSIGN');
    expect(code(await manager.put(`/crm/leads/${lead.id}`, { ...body, ownerId: outsider.user.id }))).toBe('INVALID_OWNER');
    const employee = await addMember(admin, 'employee');
    expect(code(await manager.put(`/crm/leads/${lead.id}`, { ...body, ownerId: employee.user.id }))).toBe('INVALID_OWNER');

    await ok(manager.put(`/crm/leads/${lead.id}`, { ...body, ownerId: rival.user.id }));
    await rep.get(`/crm/leads/${lead.id}`).expect(404);
    await ok(rival.get(`/crm/leads/${lead.id}`));
    expect((await ok(rival.get('/crm/activities?view=open'))).items.map((a) => a.subject)).toContain('Handover');
    expect((await ok(rival.get('/notifications'))).items[0].message).toBe('You were assigned the lead Private lead.');
  });

  test('owning a deal opens its customer, and shows colleagues’ deals without opening them', async () => {
    await ok(manager.post('/crm/deals', { title: 'Second', amount: 1, customerId: customer.id, ownerId: rival.user.id }), 201);
    const { deals } = await ok(rival.get(`/crm/customers/${customer.id}`));
    expect(deals.map((d) => [d.title, d.canOpen])).toEqual([['Second', true], ['Private deal', false]]);
  });

  test('people without CRM access are denied', async () => {
    const employee = await addMember(admin, 'employee');
    for (const path of ['leads', 'customers', 'contacts', 'deals', 'activities', 'quotations', 'owners']) {
      await employee.get(`/crm/${path}`).expect(403);
    }
    expect((await ok(employee.get('/dashboard'))).sales).toBeUndefined();
    const { role } = await ok(admin.post('/roles', { name: 'CRM viewer', permissions: ['crm.read', 'crm.all'] }), 201);
    const viewer = await addMember(admin, role.id);
    await viewer.get(`/crm/deals/${deal.id}`).expect(200);
    await viewer.post('/crm/leads', { name: 'No' }).expect(403);
    await stage(viewer, deal.id, { stage: 'won' }).expect(403);
  });

  test('assignment lists only active members with CRM access', async () => {
    expect((await ok(rep.get('/crm/owners'))).items).toHaveLength(1);
    const before = (await ok(manager.get('/crm/owners'))).items.map((o) => o.id);
    expect(before).toEqual(expect.arrayContaining([rep.user.id, rival.user.id, manager.user.id]));
    const leaver = await addMember(admin, 'sales_executive');
    await ok(admin.patch(`/members/${await memberIdOf(admin, leaver)}`, { status: 'inactive' }));
    expect((await ok(manager.get('/crm/owners'))).items.map((o) => o.id)).not.toContain(leaver.user.id);
  });
});

describe('lists, activities and reminders', () => {
  test('search treats special characters as text', async () => {
    await newLead(rep, { name: 'Dot (test) a.b' });
    const names = async (q) => (await ok(rep.get(`/crm/leads?q=${encodeURIComponent(q)}`))).items.map((l) => l.name);
    expect(await names('(TEST) a.b')).toEqual(['Dot (test) a.b']);
    expect(await names('a.*b')).toEqual([]);
  });

  test('open deals show the earliest unfinished step and an overdue close date', async () => {
    const past = '2020-01-01T10:00:00Z';
    const { lead, dealId } = await newLeadDeal();
    const get = async () => (await ok(rep.get(`/crm/deals/${dealId}`))).deal;
    const onBoard = async () => (await ok(rep.get('/crm/deals'))).stages.flatMap((c) => c.items).find((d) => d.id === dealId);
    const plan = async (subject, dueAt, extra) => (await ok(rep.post('/crm/activities', { type: 'call', subject, dueAt, dealId, ...extra }), 201)).activity;
    expect(await get()).toMatchObject({ nextStep: null, closeOverdue: false });

    await plan('Later', '2031-01-01T10:00:00Z');
    await plan('Just a note', null, { type: 'note' });
    const sooner = await plan('Sooner', '2030-01-01T10:00:00Z');
    expect((await get()).nextStep).toMatchObject({ id: sooner.id, subject: 'Sooner', type: 'call', overdue: false });

    // Work planned on the lead before it became a deal still counts.
    await inSales(() => Activity.create([{ leadId: lead.id, assigneeId: rep.user.id, type: 'call', subject: 'From the lead', dueAt: past }]));
    expect((await onBoard()).nextStep).toMatchObject({ subject: 'From the lead', overdue: true });
    await ok(rep.patch(`/crm/activities/${(await get()).nextStep.id}/completion`, { completed: true }));
    expect((await onBoard()).nextStep).toMatchObject({ subject: 'Sooner', overdue: false });

    const edit = (expectedCloseDate) => ok(rep.put(`/crm/deals/${dealId}`, { title: 'Website', amount: 1, probability: 20, expectedCloseDate }));
    const today = todayIn('Asia/Kolkata');
    expect((await edit(today)).deal.closeOverdue).toBe(false);
    expect((await edit(addDays(today, -1))).deal.closeOverdue).toBe(true);
    expect((await onBoard()).closeOverdue).toBe(true);

    // A closed deal has nothing left to chase.
    await ok(stage(rep, dealId, { stage: 'lost', lostReason: 'Budget' }));
    expect(await get()).toMatchObject({ nextStep: null, closeOverdue: false });
    expect(await onBoard()).toMatchObject({ nextStep: null, closeOverdue: false });
  });

  test('pipeline totals match the deals behind them', async () => {
    const seller = await addMember(admin, 'sales_executive');
    await newLeadDeal(seller);
    await newLeadDeal(seller);
    const { stages } = await ok(manager.get(`/crm/deals?ownerId=${seller.user.id}`));
    expect(stages[0]).toMatchObject({ stage: 'qualification', count: 2, totals: [{ currency: 'INR', amount: 8_000_000 }] });
    expect((await ok(seller.get('/dashboard'))).sales).toMatchObject({ openDeals: 2, activeLeads: 0, winRate: null });
  });

  test('activities need one target, and a date unless they are notes', async () => {
    const lead = await newLead();
    const dueAt = '2030-01-01T10:00:00+05:30';
    await rep.post('/crm/activities', { type: 'call', subject: 'No target', dueAt }).expect(400);
    await rep.post('/crm/activities', { type: 'call', subject: 'No date', leadId: lead.id }).expect(400);
    const { activity } = await ok(rep.post('/crm/activities', { type: 'call', subject: 'Good', dueAt, leadId: lead.id }), 201);
    expect(activity.dueAt).toBe('2030-01-01T04:30:00.000Z');
    const done = await ok(rep.patch(`/crm/activities/${activity.id}/completion`, { completed: true }));
    expect(done.activity.completedAt).not.toBeNull();
  });

  test('reminds the assignee once when an activity falls due', async () => {
    const lead = await newLead();
    const { activity } = await ok(
      rep.post('/crm/activities', { type: 'follow_up', subject: 'Ring back', dueAt: '2020-01-01T10:00:00Z', leadId: lead.id }),
      201,
    );
    await Promise.all([sendDueReminders(), sendDueReminders()]);
    await sendDueReminders();
    const inbox = (await ok(rep.get('/notifications'))).items.filter((n) => n.message.includes('Ring back'));
    expect(inbox).toMatchObject([{ message: 'Due now: Ring back', link: `/app/crm/leads/${lead.id}` }]);
    expect((await inSales(() => Activity.findById(activity.id))).remindedAt).not.toBeNull();
  });

  test('customers with deals cannot be deleted, others go with their contacts', async () => {
    const { customer } = await ok(rep.post('/crm/customers', { name: 'Short lived' }), 201);
    const { contact } = await ok(rep.post(`/crm/customers/${customer.id}/contacts`, { name: 'Gone' }), 201);
    const { deal } = await ok(rep.post('/crm/deals', { title: 'Keeps it', amount: 1, customerId: customer.id }), 201);
    expect(code(await rep.delete(`/crm/customers/${customer.id}`))).toBe('CUSTOMER_HAS_DEALS');
    await inSales(() => Deal.deleteOne({ _id: deal.id }));
    await rep.delete(`/crm/customers/${customer.id}`).expect(204);
    await rep.put(`/crm/contacts/${contact.id}`, { name: 'x' }).expect(404);
  });

  test('organizations created before the CRM can issue quotations', async () => {
    const old = await registerCompany('Old Co');
    await Organization.collection.updateOne({ slug: old.organization.slug }, { $unset: { counters: 1 } });
    const { customer } = await ok(old.post('/crm/customers', { name: 'Client' }), 201);
    const { deal } = await ok(old.post('/crm/deals', { title: 'First', amount: 1, customerId: customer.id }), 201);
    expect((await newQuotation(old, deal.id)).number).toBe('Q-0001');
  });
});
