import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { addDays, todayIn } from '../src/core/money.js';
import { addMember, connect, disconnect, lastMail, registerCompany } from './helpers.js';

let admin;
let pm;
let otherPm;
let finance;
let staff;
let sales;
let outsider;
beforeAll(async () => {
  await connect();
  admin = await registerCompany('Delivery Co');
  pm = await addMember(admin, 'project_manager');
  otherPm = await addMember(admin, 'project_manager');
  finance = await addMember(admin, 'finance_manager');
  staff = await addMember(admin, 'employee');
  sales = await addMember(admin, 'sales_executive');
  outsider = await registerCompany('Other Delivery Co');
});
afterAll(disconnect);

const today = todayIn('Asia/Kolkata');
const soon = addDays(today, 15);
const code = (res) => res.body.error?.code;
const fields = (res) => res.body.error.details.map((d) => d.field);
const ok = async (req, status = 200) => {
  const res = await req;
  if (res.status !== status) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};

let count = 0;
async function wonDeal(amount = 11_800_000) {
  count += 1;
  const { customer } = await ok(sales.post('/crm/customers', { name: `Client ${count}`, email: `client${count}@example.com` }), 201);
  const { deal } = await ok(sales.post('/crm/deals', { title: `Website ${count}`, amount, customerId: customer.id }), 201);
  await ok(sales.patch(`/crm/deals/${deal.id}/stage`, { stage: 'won' }));
  return { ...deal, customer };
}
const newProject = async (who = pm, extra) => {
  const deal = await wonDeal();
  const { project } = await ok(who.post('/erp/projects', { dealId: deal.id, name: deal.title, ...extra }), 201);
  return { ...project, deal };
};
const line = (unitPrice, taxRate = 18) => ({ description: 'Design and build', quantity: 1, unitPrice, taxRate });
const newInvoice = async (projectId, unitPrice = 1_000_000, extra) =>
  (await ok(finance.post('/erp/invoices', { projectId, items: [line(unitPrice)], dueDate: soon, ...extra }), 201)).invoice;
const issued = async (projectId, unitPrice) => {
  const { id } = await newInvoice(projectId, unitPrice);
  return (await ok(finance.post(`/erp/invoices/${id}/issue`, {}))).invoice;
};
const payment = (amount, extra) => ({ requestKey: randomUUID(), amount, receivedOn: today, method: 'upi', ...extra });

describe('projects', () => {
  test('start from a won deal, and only once', async () => {
    const { customer } = await ok(sales.post('/crm/customers', { name: 'Undecided' }), 201);
    const { deal: open } = await ok(sales.post('/crm/deals', { title: 'Maybe', amount: 100, customerId: customer.id }), 201);
    expect(code(await pm.post('/erp/projects', { dealId: open.id, name: 'Too early' }))).toBe('DEAL_NOT_WON');

    const deal = await wonDeal();
    expect((await ok(pm.get('/notifications'))).items[0].message).toContain(deal.title);
    expect((await ok(pm.get('/erp/projects/ready-deals'))).items.map((d) => d.id)).toContain(deal.id);

    const body = { dealId: deal.id, name: 'Website build' };
    const results = await Promise.all([1, 2, 3].map(() => pm.post('/erp/projects', body)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const { project } = results.find((r) => r.status === 201).body;
    expect(project).toMatchObject({
      number: expect.stringMatching(/^P-\d{4}$/),
      status: 'planned',
      customer: { id: deal.customer.id },
      manager: { id: pm.user.id },
      value: 11_800_000,
      currency: 'INR',
    });
    expect((await ok(pm.get('/erp/projects/ready-deals'))).items.map((d) => d.id)).not.toContain(deal.id);

    // The deal shows its project, and cannot be reopened underneath it.
    expect((await ok(sales.get(`/crm/deals/${deal.id}`))).project).toMatchObject({ id: project.id, canOpen: false });
    expect(code(await sales.patch(`/crm/deals/${deal.id}/stage`, { stage: 'negotiation' }))).toBe('DEAL_HAS_PROJECT');
  });

  test('managers run their own projects, and only administrators reassign them', async () => {
    const project = await newProject();
    const path = `/erp/projects/${project.id}`;
    const body = { name: 'Renamed', dueDate: soon };
    await otherPm.get(path).expect(404);
    await otherPm.put(path, body).expect(404);
    expect((await ok(otherPm.get('/erp/projects'))).items.map((p) => p.id)).not.toContain(project.id);
    expect(code(await pm.put(path, { ...body, managerId: otherPm.user.id }))).toBe('CANNOT_REASSIGN');
    expect(code(await admin.put(path, { ...body, managerId: staff.user.id }))).toBe('INVALID_MANAGER');
    await ok(admin.put(path, { ...body, managerId: otherPm.user.id }));
    await pm.get(path).expect(404);
    await ok(otherPm.get(path));
    expect((await ok(otherPm.get('/notifications'))).items[0]).toMatchObject({ link: `/app/erp/projects/${project.id}` });
    // Billing reads every project but does not run them.
    expect(await ok(finance.get(path))).toMatchObject({ canRun: false, canBill: true });
    await finance.put(path, body).expect(403);
    expect(fields(await otherPm.put(path, { name: 'Backwards', startDate: soon, dueDate: today }).expect(400))).toEqual(['dueDate']);
  });

  test('cannot be completed with open tasks, and closed work is locked', async () => {
    const { id } = await newProject();
    const task = { projectId: id, title: 'Wireframes', assigneeId: staff.user.id };
    const { task: created } = await ok(pm.post('/erp/tasks', task), 201);
    expect(code(await pm.patch(`/erp/projects/${id}/status`, { status: 'completed' }))).toBe('OPEN_TASKS');
    await ok(staff.patch(`/erp/tasks/${created.id}/status`, { status: 'done' }));
    await ok(pm.patch(`/erp/projects/${id}/status`, { status: 'completed' }));
    expect(code(await pm.post('/erp/tasks', task))).toBe('PROJECT_CLOSED');
    expect(code(await staff.patch(`/erp/tasks/${created.id}/status`, { status: 'todo' }))).toBe('PROJECT_CLOSED');
    expect(code(await pm.delete(`/erp/projects/${id}`))).toBe('PROJECT_STARTED');
  });

  test('a project started by mistake can be deleted, which frees its deal', async () => {
    const { id, deal } = await newProject();
    await ok(pm.post(`/erp/projects/${id}/milestones`, { name: 'Launch' }), 201);
    await pm.delete(`/erp/projects/${id}`).expect(204);
    await ok(pm.post('/erp/projects', { dealId: deal.id, name: 'Second try' }), 201);
  });
});

describe('tasks', () => {
  test('staff see and update only their own tasks', async () => {
    const { id: projectId } = await newProject();
    const { task } = await ok(pm.post('/erp/tasks', { projectId, title: 'Build menu page', assigneeId: staff.user.id, dueDate: addDays(today, -1), priority: 'high' }), 201);
    const { task: hidden } = await ok(pm.post('/erp/tasks', { projectId, title: 'Hidden task', assigneeId: pm.user.id }), 201);
    expect(task.overdue).toBe(true);
    expect((await ok(staff.get('/notifications'))).items[0].message).toBe('You were assigned the task Build menu page.');

    const mine = (await ok(staff.get('/erp/tasks?who=everyone'))).items;
    expect(mine.map((t) => t.id)).toContain(task.id);
    expect(mine.map((t) => t.id)).not.toContain(hidden.id);
    expect(mine[0].project).toMatchObject({ id: projectId, canOpen: false });
    await ok(staff.patch(`/erp/tasks/${task.id}/status`, { status: 'in_progress' }));
    await staff.patch(`/erp/tasks/${hidden.id}/status`, { status: 'done' }).expect(404);
    await staff.put(`/erp/tasks/${task.id}`, { title: 'Easier', assigneeId: staff.user.id }).expect(403);
    await staff.get(`/erp/projects/${projectId}`).expect(403);
    await staff.get('/erp/invoices').expect(403);

    expect((await ok(pm.get('/erp/tasks?who=everyone&q=menu'))).items.map((t) => t.id)).toContain(task.id);
    expect((await ok(staff.get('/dashboard'))).delivery).toMatchObject({ myOverdueTasks: 1 });
    const listed = (await ok(pm.get('/erp/projects?limit=100'))).items.find((p) => p.id === projectId);
    expect(listed.tasks).toEqual({ total: 2, done: 0 });
  });

  test('cannot go to outsiders or into someone else’s project', async () => {
    const { id: projectId } = await newProject();
    expect(code(await pm.post('/erp/tasks', { projectId, title: 'Task', assigneeId: outsider.user.id }))).toBe('INVALID_ASSIGNEE');
    await otherPm.post('/erp/tasks', { projectId, title: 'Task', assigneeId: staff.user.id }).expect(404);
  });
});

describe('milestones', () => {
  test('are billed once, after completion and approval', async () => {
    const { id: projectId } = await newProject();
    const { milestone } = await ok(pm.post(`/erp/projects/${projectId}/milestones`, { name: 'Design signed off', amount: 4_000_000, dueDate: soon }), 201);
    const setStatus = (who, status) => who.patch(`/erp/milestones/${milestone.id}/status`, { status });
    const bill = () => finance.post('/erp/invoices', { projectId, milestoneId: milestone.id, items: [line(4_000_000)], dueDate: soon });

    expect(code(await setStatus(finance, 'approved'))).toBe('NOT_COMPLETED');
    expect(code(await bill())).toBe('NOT_APPROVED');
    await ok(setStatus(pm, 'completed'));
    expect((await ok(finance.get('/notifications'))).items[0].message).toContain('needs approval');
    await setStatus(pm, 'approved').expect(403);
    await setStatus(finance, 'pending').expect(403);
    await ok(setStatus(finance, 'approved'));
    expect((await ok(finance.get(`/erp/projects/${projectId}/billing`))).milestones.map((m) => m.id)).toEqual([milestone.id]);

    const results = await Promise.all([bill(), bill()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const { invoice } = results.find((r) => r.status === 201).body;
    expect((await ok(finance.get(`/erp/projects/${projectId}/billing`))).milestones).toEqual([]);
    expect(code(await setStatus(finance, 'completed'))).toBe('MILESTONE_INVOICED');

    // Voiding the invoice makes the milestone billable again.
    await ok(finance.post(`/erp/invoices/${invoice.id}/issue`, {}));
    await ok(finance.post(`/erp/invoices/${invoice.id}/void`, { reason: 'Wrong amount' }));
    await ok(bill(), 201);
  });

  test('cannot be billed through another project', async () => {
    const [a, b] = [await newProject(), await newProject()];
    const { milestone } = await ok(pm.post(`/erp/projects/${a.id}/milestones`, { name: 'Phase one', amount: 100 }), 201);
    expect(code(await finance.post('/erp/invoices', { projectId: b.id, milestoneId: milestone.id, items: [line(100)], dueDate: soon }))).toBe('INVALID_MILESTONE');
    await otherPm.patch(`/erp/milestones/${milestone.id}/status`, { status: 'completed' }).expect(404);
  });
});

describe('invoices and payments', () => {
  test('an invoice is issued, emailed, part paid and settled', async () => {
    const project = await newProject();
    const draft = await newInvoice(project.id, 10_000_000);
    expect(draft).toMatchObject({ number: null, state: 'draft', subtotal: 10_000_000, tax: 1_800_000, total: 11_800_000 });
    expect(code(await finance.post(`/erp/invoices/${draft.id}/payments`, payment(100)))).toBe('NOT_ISSUED');

    const { customer } = project.deal;
    const sent = await ok(finance.post(`/erp/invoices/${draft.id}/issue`, { email: customer.email }));
    expect(sent).toMatchObject({ emailed: true, invoice: { state: 'unpaid', balance: 11_800_000, issuedOn: today } });
    const { number } = sent.invoice;
    expect(number).toMatch(/^INV-\d{4}$/);
    expect(lastMail(customer.email).attachments[0].filename).toBe(`${number}.pdf`);

    const pay = (amount, extra) => finance.post(`/erp/invoices/${draft.id}/payments`, payment(amount, extra));
    const part = await ok(pay(5_000_000), 201);
    expect(part.invoice).toMatchObject({ state: 'partly_paid', paid: 5_000_000, balance: 6_800_000 });
    expect(fields(await pay(6_800_001).expect(400))).toEqual(['amount']);
    expect(fields(await pay(100, { receivedOn: addDays(today, 1) }).expect(400))).toEqual(['receivedOn']);
    await pay(0).expect(400);
    await pay(10.5).expect(400);
    const full = await ok(pay(6_800_000), 201);
    expect(full.invoice).toMatchObject({ state: 'paid', balance: 0 });

    // Shared with the project, and with the customer's sales history.
    expect((await ok(pm.get(`/erp/projects/${project.id}`))).billing).toEqual({ invoiced: 11_800_000, outstanding: 0, received: 11_800_000, costs: 0, contribution: 10_000_000 });
    const history = await ok(sales.get(`/crm/customers/${customer.id}`));
    expect(history.invoices).toMatchObject([{ number, state: 'paid', canOpen: false }]);
    expect(history.projects).toMatchObject([{ id: project.id, canOpen: false }]);
  });

  test('a repeated payment request is recorded once', async () => {
    const { id } = await issued((await newProject()).id);
    const body = payment(300_000);
    await Promise.all([1, 2, 3].map(() => finance.post(`/erp/invoices/${id}/payments`, body)));
    const { invoice, payments } = await ok(finance.get(`/erp/invoices/${id}`));
    expect(payments).toHaveLength(1);
    expect(invoice.balance).toBe(1_180_000 - 300_000);
  });

  test('simultaneous payments cannot exceed the balance', async () => {
    const { id, total } = await issued((await newProject()).id);
    const results = await Promise.all([1, 2, 3].map(() => finance.post(`/erp/invoices/${id}/payments`, payment(total / 2))));
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 400]);
    expect((await ok(finance.get(`/erp/invoices/${id}`))).invoice).toMatchObject({ balance: 0, state: 'paid' });
  });

  test('a mistaken payment is reversed, not erased', async () => {
    const { id, total } = await issued((await newProject()).id);
    const { payments } = await ok(finance.post(`/erp/invoices/${id}/payments`, payment(total)), 201);
    expect(code(await finance.post(`/erp/invoices/${id}/void`, { reason: 'x' }))).toBe('INVOICE_HAS_PAYMENTS');
    const reverse = () => finance.post(`/erp/invoices/${id}/payments/${payments[0].id}/reverse`, { reason: 'Cheque bounced' });
    const after = await ok(reverse());
    expect(after.invoice).toMatchObject({ state: 'unpaid', balance: total });
    expect(after.payments).toMatchObject([{ reversed: true, reversalReason: 'Cheque bounced' }]);
    expect(code(await reverse())).toBe('ALREADY_REVERSED');
  });

  test('issued invoices are fixed, and keep the details they were issued with', async () => {
    const project = await newProject();
    const { id } = await issued(project.id);
    const body = { items: [line(1)], dueDate: soon };
    expect(code(await finance.put(`/erp/invoices/${id}`, body))).toBe('INVOICE_LOCKED');
    expect(code(await finance.delete(`/erp/invoices/${id}`))).toBe('INVOICE_LOCKED');
    await ok(sales.put(`/crm/customers/${project.deal.customer.id}`, { name: 'New legal name' }));
    expect((await ok(finance.get(`/erp/invoices/${id}`))).invoice.recipient).toBe(project.deal.title.replace('Website', 'Client'));
    const pdf = await finance.get(`/erp/invoices/${id}/pdf`).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('numbers follow the order of issue, without gaps from deleted drafts', async () => {
    const { id: projectId } = await newProject();
    const first = await issued(projectId);
    const unused = await newInvoice(projectId);
    await finance.delete(`/erp/invoices/${unused.id}`).expect(204);
    const second = await issued(projectId);
    const value = (i) => Number(i.number.split('-')[1]);
    expect(value(second)).toBe(value(first) + 1);
  });

  test('rejects invalid content', async () => {
    const { id: projectId } = await newProject();
    const attempt = (extra) => finance.post('/erp/invoices', { projectId, items: [line(100)], dueDate: soon, ...extra });
    await attempt({ items: [] }).expect(400);
    await attempt({ items: [line(0)] }).expect(400);
    await attempt({ items: [line(-5)] }).expect(400);
    await attempt({ dueDate: addDays(today, -1) }).expect(400);
    await attempt({ dueDate: '2026-02-30' }).expect(400);
  });

  test('dashboard totals match the invoices and payments behind them', async () => {
    const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
    const [{ billing }, invoices, payments] = await Promise.all([
      ok(finance.get('/dashboard')),
      ok(finance.get('/erp/invoices?state=outstanding&limit=100')),
      ok(finance.get('/erp/payments?limit=100')),
    ]);
    expect(billing.outstanding).toEqual([{ currency: 'INR', amount: sum(invoices.items, 'balance') }]);
    expect(billing.receivedThisMonth).toEqual([{ currency: 'INR', amount: sum(payments.items.filter((p) => !p.reversed), 'amount') }]);
  });
});

describe('access', () => {
  let ids;
  beforeAll(async () => {
    const project = await newProject();
    const { task } = await ok(pm.post('/erp/tasks', { projectId: project.id, title: 'Private task', assigneeId: staff.user.id }), 201);
    const { milestone } = await ok(pm.post(`/erp/projects/${project.id}/milestones`, { name: 'Private milestone' }), 201);
    const invoice = await issued(project.id);
    const { payments } = await ok(finance.post(`/erp/invoices/${invoice.id}/payments`, payment(100)), 201);
    ids = { deal: await wonDeal(), project: project.id, task: task.id, milestone: milestone.id, invoice: invoice.id, payment: payments[0].id };
  });

  test('another company reaches nothing', async () => {
    const o = outsider;
    const me = o.user.id;
    const invoiceBody = { items: [line(100)], dueDate: soon };
    const attempts = [
      o.post('/erp/projects', { dealId: ids.deal.id, name: 'Stolen' }),
      o.get(`/erp/projects/${ids.project}`),
      o.get(`/erp/projects/${ids.project}/billing`),
      o.put(`/erp/projects/${ids.project}`, { name: 'Stolen' }),
      o.patch(`/erp/projects/${ids.project}/status`, { status: 'active' }),
      o.delete(`/erp/projects/${ids.project}`),
      o.post(`/erp/projects/${ids.project}/milestones`, { name: 'Stolen' }),
      o.put(`/erp/milestones/${ids.milestone}`, { name: 'Stolen' }),
      o.patch(`/erp/milestones/${ids.milestone}/status`, { status: 'completed' }),
      o.delete(`/erp/milestones/${ids.milestone}`),
      o.post('/erp/tasks', { projectId: ids.project, title: 'Stolen', assigneeId: me }),
      o.put(`/erp/tasks/${ids.task}`, { title: 'Stolen', assigneeId: me }),
      o.patch(`/erp/tasks/${ids.task}/status`, { status: 'done' }),
      o.delete(`/erp/tasks/${ids.task}`),
      o.post('/erp/invoices', { ...invoiceBody, projectId: ids.project }),
      o.get(`/erp/invoices/${ids.invoice}`),
      o.get(`/erp/invoices/${ids.invoice}/pdf`),
      o.put(`/erp/invoices/${ids.invoice}`, invoiceBody),
      o.delete(`/erp/invoices/${ids.invoice}`),
      o.post(`/erp/invoices/${ids.invoice}/issue`, { email: 'thief@example.com' }),
      o.post(`/erp/invoices/${ids.invoice}/void`, { reason: 'x' }),
      o.post(`/erp/invoices/${ids.invoice}/payments`, payment(100)),
      o.post(`/erp/invoices/${ids.invoice}/payments/${ids.payment}/reverse`, { reason: 'x' }),
    ];
    const statuses = (await Promise.all(attempts)).map((r) => r.status);
    expect(statuses).toEqual(attempts.map(() => 404));
    for (const path of ['projects', 'projects/ready-deals', 'tasks?who=everyone', 'invoices', 'payments']) {
      expect((await ok(o.get(`/erp/${path}`))).items).toEqual([]);
    }
  });

  test('project managers read their invoices but cannot bill', async () => {
    await ok(pm.get(`/erp/invoices/${ids.invoice}`));
    await otherPm.get(`/erp/invoices/${ids.invoice}`).expect(404);
    const denied = await Promise.all([
      pm.post(`/erp/invoices/${ids.invoice}/payments`, payment(100)),
      pm.post(`/erp/invoices/${ids.invoice}/void`, { reason: 'x' }),
      pm.get('/erp/payments'),
      sales.get('/erp/projects'),
      sales.get(`/erp/invoices/${ids.invoice}`),
    ]);
    expect(denied.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
  });
});
