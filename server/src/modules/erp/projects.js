import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction, isDuplicateKey } from '../../core/db.js';
import { conflict, forbidden, notFound } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { assertCurrent, lock, membersWith, nextNumber, notify, person, searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Deal, Expense, Invoice, Milestone, Project, Quotation, Task } from '../../models/index.js';
import { CLOSED_PROJECT, MILESTONE_STATUSES, PROJECT_STATUSES } from '../../models/erp.js';
import { bills, canRunProject, findProject, lockRunning, projectFilter, resolveManager } from './access.js';
import { expenseRefs, presentExpense } from './expenses.js';
import { invoiceSummary, today } from './invoice-view.js';
import { presentTask } from './tasks.js';

const projectFields = {
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(150),
  description: s.text(5000).default(''),
  managerId: s.objectId.optional(),
  startDate: s.calendarDate.nullable().default(null),
  dueDate: s.calendarDate.nullable().default(null),
};
const milestoneFields = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(150),
  dueDate: s.calendarDate.nullable().default(null),
  amount: s.money.min(1, 'Enter an amount above 0, or leave it empty').nullable().default(null),
});

function checkDates({ startDate, dueDate }) {
  if (startDate && dueDate && dueDate < startDate) throw fieldProblem('dueDate', 'Choose a date after the start date');
}

const refs = [
  { path: 'managerId', select: 'name' },
  { path: 'customerId', select: 'name' },
];
const present = (p, req) => ({
  id: p.id,
  version: p.__v ?? 0,
  number: p.number,
  name: p.name,
  description: p.description,
  status: p.status,
  overdue: !CLOSED_PROJECT.includes(p.status) && Boolean(p.dueDate) && p.dueDate < today(req),
  customer: p.customerId && { id: p.customerId.id, name: p.customerId.name },
  manager: person(p.managerId),
  startDate: p.startDate,
  dueDate: p.dueDate,
  value: p.value,
  currency: p.currency,
  createdAt: p.createdAt,
});
const respond = async (project, req) => {
  await project.populate(refs);
  return { project: present(project, req) };
};
const presentMilestone = (m) => ({ id: m.id, name: m.name, dueDate: m.dueDate, amount: m.amount, status: m.status });

const auditProject = (event, project, metadata) =>
  recordAudit(event, { targetType: 'Project', targetId: project._id, metadata: { name: project.name, ...metadata } });
const auditMilestone = (event, milestone, metadata) =>
  recordAudit(event, { targetType: 'Milestone', targetId: milestone._id, metadata: { name: milestone.name, ...metadata } });
const linkTo = (project) => `/app/erp/projects/${project.id}`;

/** Finished and total task counts per project. */
async function taskCounts(projectIds) {
  const rows = await Task.aggregate([
    { $match: { projectId: { $in: projectIds } } },
    { $group: { _id: '$projectId', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
  ]);
  const counts = new Map(rows.map(({ _id, total, done }) => [String(_id), { total, done }]));
  return (project) => counts.get(project.id) ?? { total: 0, done: 0 };
}

/** The live invoice of a milestone, if any. A void one does not count. */
const invoiceOf = (milestone) => Invoice.findOne({ milestoneId: milestone._id, status: { $ne: 'void' } });

export const projects = Router();

projects.get(
  '/',
  can('erp.projects', 'erp.billing'),
  validate({ query: s.pageQuery.extend({ q: s.text(100).default(''), status: z.enum(['open', ...PROJECT_STATUSES]).optional() }) }),
  async (req, res) => {
    const { page, limit, q, status } = req.valid.query;
    const filter = {
      $and: [
        projectFilter(req),
        searchFilter(q, ['name', 'number']),
        status ? { status: status === 'open' ? { $nin: CLOSED_PROJECT } : status } : {},
      ],
    };
    const [items, total] = await Promise.all([
      Project.find(filter).sort('-createdAt -_id').skip((page - 1) * limit).limit(limit).populate(refs),
      Project.countDocuments(filter),
    ]);
    const tasks = await taskCounts(items.map((p) => p._id));
    res.json({ page, limit, total, items: items.map((p) => ({ ...present(p, req), tasks: tasks(p) })) });
  },
);

/** Won deals that have no project yet. */
projects.get('/ready-deals', can('erp.projects'), async (_req, res) => {
  const deals = await Deal.find({ stage: 'won', _id: { $nin: await Project.distinct('dealId') } })
    .sort('-closedAt')
    .limit(100)
    .populate('customerId', 'name');
  res.json({
    items: deals.map((d) => ({ id: d.id, title: d.title, customer: d.customerId?.name, amount: d.amount, currency: d.currency })),
  });
});

projects.post('/', can('erp.projects'), validate({ body: z.object({ ...projectFields, dealId: s.objectId }) }), async (req, res) => {
  const { dealId, managerId: requested, ...content } = req.valid.body;
  checkDates(content);
  const managerId = await resolveManager(req, requested);
  const exists = () => conflict('PROJECT_EXISTS', 'A project was already started from this deal.');
  const project = await inTransaction(async () => {
    // The lock keeps the deal from being reopened while the project is created.
    await lock(Deal, dealId, 'Deal');
    const deal = await Deal.findById(dealId);
    if (deal.stage !== 'won') throw conflict('DEAL_NOT_WON', 'A project can only start from a won deal.');
    if (await Project.exists({ dealId })) throw exists();
    const number = await nextNumber(req, 'project', 'P');
    const [created] = await Project.create([
      { ...content, number, dealId, managerId, customerId: deal.customerId, value: deal.amount, currency: deal.currency },
    ]);
    await auditProject('project.created', created);
    await notify(req, [managerId], 'erp.assigned', `You are managing the new project ${created.name}.`, linkTo(created));
    return created;
  }).catch((err) => {
    throw isDuplicateKey(err) ? exists() : err;
  });
  res.status(201).json(await respond(project, req));
});

projects.get('/:id', can('erp.projects', 'erp.billing'), validate({ params: s.idParams }), async (req, res) => {
  const project = await findProject(req, req.valid.params.id);
  const [milestones, tasks, invoices, expenses] = await Promise.all([
    Milestone.find({ projectId: project._id }).sort('dueDate createdAt'),
    Task.find({ projectId: project._id }).sort('dueDate createdAt').populate('assigneeId', 'name'),
    Invoice.find({ projectId: project._id }).sort('-createdAt'),
    Expense.find({ projectId: project._id }).sort('-spentOn -_id').populate(expenseRefs),
  ]);
  const running = canRunProject(req, project);
  const invoiceFor = new Map(invoices.filter((i) => i.milestoneId && i.status !== 'void').map((i) => [String(i.milestoneId), i]));
  const issued = invoices.filter((i) => i.status === 'issued');
  const invoiced = issued.reduce((sum, i) => sum + i.total, 0);
  const beforeTax = issued.reduce((sum, i) => sum + i.subtotal, 0);
  const costs = expenses.filter((e) => e.status === 'approved').reduce((sum, e) => sum + e.amount, 0);
  const outstanding = issued.reduce((sum, i) => sum + i.balance, 0);
  res.json({
    ...(await respond(project, req)),
    canRun: running,
    canBill: bills(req),
    billing: { invoiced, outstanding, received: invoiced - outstanding, costs, contribution: beforeTax - costs },
    milestones: milestones.map((m) => {
      const invoice = invoiceFor.get(m.id);
      return { ...presentMilestone(m), invoice: invoice ? { id: invoice.id, number: invoice.number } : null };
    }),
    tasks: tasks.map((t) => presentTask(t, req)),
    invoices: invoices.map((i) => invoiceSummary(i, req)),
    expenses: expenses.map((e) => presentExpense(e, req)),
  });
});

/** What a new invoice can be filled from: the accepted quotation and approved milestones. */
projects.get('/:id/billing', can('erp.billing'), validate({ params: s.idParams }), async (req, res) => {
  const project = await findProject(req, req.valid.params.id);
  const [quotation, milestones, billed] = await Promise.all([
    Quotation.findOne({ dealId: project.dealId, status: 'accepted' }),
    Milestone.find({ projectId: project._id, status: 'approved', amount: { $ne: null } }).sort('dueDate createdAt'),
    Invoice.distinct('milestoneId', { projectId: project._id, status: { $ne: 'void' } }),
  ]);
  const taken = new Set(billed.map(String));
  res.json({
    ...(await respond(project, req)),
    quotation: quotation && {
      number: quotation.number,
      items: quotation.items.map(({ description, quantity, unitPrice, taxRate }) => ({ description, quantity, unitPrice, taxRate })),
    },
    milestones: milestones.filter((m) => !taken.has(m.id)).map(presentMilestone),
  });
});

projects.put('/:id', can('erp.projects'), validate({ params: s.idParams, body: z.object(projectFields) }), async (req, res) => {
  const { managerId: requested, ...content } = req.valid.body;
  checkDates(content);
  const project = await inTransaction(async () => {
    const found = await lockRunning(req, req.valid.params.id);
    const previous = found.managerId;
    const managerId = await resolveManager(req, requested, previous);
    assertCurrent(req, found);
    found.set({ ...content, managerId });
    await found.save();
    if (!previous.equals(managerId)) {
      await notify(req, [managerId], 'erp.assigned', `You are now managing the project ${found.name}.`, linkTo(found));
    }
    await auditProject('project.updated', found);
    return found;
  });
  res.json(await respond(project, req));
});

projects.patch(
  '/:id/status',
  can('erp.projects'),
  validate({ params: s.idParams, body: z.object({ status: z.enum(PROJECT_STATUSES) }) }),
  async (req, res) => {
    const { status } = req.valid.body;
    const project = await inTransaction(async () => {
      const found = await lockRunning(req, req.valid.params.id, { open: false });
      if (found.status === status) return found;
      if (status === 'completed') {
        const open = await Task.countDocuments({ projectId: found._id, status: { $ne: 'done' } });
        if (open) throw conflict('OPEN_TASKS', `Finish or delete the ${open === 1 ? 'open task' : `${open} open tasks`} first.`);
      }
      const from = found.status;
      found.status = status;
      await found.save();
      await auditProject('project.status_changed', found, { from, to: status });
      return found;
    });
    res.json(await respond(project, req));
  },
);

/** Undoes a project started by mistake. Once work or billing began, it is cancelled instead. */
projects.delete('/:id', can('erp.projects'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const project = await lockRunning(req, req.valid.params.id, { open: false });
    const used = (await Invoice.exists({ projectId: project._id })) || (await Expense.exists({ projectId: project._id }));
    if (project.status !== 'planned' || used) {
      throw conflict('PROJECT_STARTED', 'Only a planned project without invoices or expenses can be deleted. Cancel it instead.');
    }
    await Task.deleteMany({ projectId: project._id });
    await Milestone.deleteMany({ projectId: project._id });
    await Project.deleteOne({ _id: project._id });
    await auditProject('project.deleted', project);
  });
  res.status(204).end();
});

projects.post('/:id/milestones', can('erp.projects'), validate({ params: s.idParams, body: milestoneFields }), async (req, res) => {
  const milestone = await inTransaction(async () => {
    const project = await lockRunning(req, req.valid.params.id);
    const [created] = await Milestone.create([{ ...req.valid.body, projectId: project._id }]);
    await auditMilestone('milestone.created', created);
    return created;
  });
  res.status(201).json({ milestone: presentMilestone(milestone) });
});

export const milestones = Router();

/** Loads a milestone after locking its project, so approval and billing cannot overlap. */
async function lockMilestone(req, id, options) {
  const found = await Milestone.findById(id);
  if (!found) throw notFound('Milestone');
  const project = await lockRunning(req, found.projectId, options).catch((err) => {
    throw err.status === 404 ? notFound('Milestone') : err;
  });
  const milestone = await Milestone.findById(id);
  if (!milestone) throw notFound('Milestone');
  return { milestone, project };
}
const onlyPending = (milestone) => {
  if (milestone.status !== 'pending') throw conflict('MILESTONE_COMPLETED', 'Reopen this milestone before changing it.');
};

milestones.put('/:id', can('erp.projects'), validate({ params: s.idParams, body: milestoneFields }), async (req, res) => {
  const milestone = await inTransaction(async () => {
    const { milestone: found } = await lockMilestone(req, req.valid.params.id);
    onlyPending(found);
    assertCurrent(req, found);
    found.set(req.valid.body);
    await found.save();
    await auditMilestone('milestone.updated', found);
    return found;
  });
  res.json({ milestone: presentMilestone(milestone) });
});

milestones.delete('/:id', can('erp.projects'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const { milestone } = await lockMilestone(req, req.valid.params.id);
    onlyPending(milestone);
    await Milestone.deleteOne({ _id: milestone._id });
    await auditMilestone('milestone.deleted', milestone);
  });
  res.status(204).end();
});

/**
 * The project manager marks a milestone completed, or reopens it. Someone with erp.billing
 * then approves it, which allows it to be invoiced, or withdraws the approval.
 */
milestones.patch(
  '/:id/status',
  can('erp.projects', 'erp.billing'),
  validate({ params: s.idParams, body: z.object({ status: z.enum(MILESTONE_STATUSES) }) }),
  async (req, res) => {
    const { status } = req.valid.body;
    const milestone = await inTransaction(async () => {
      const reachable = await Milestone.findById(req.valid.params.id);
      if (!reachable) throw notFound('Milestone');
      const project = await findProject(req, reachable.projectId).catch((err) => {
        throw err.status === 404 ? notFound('Milestone') : err;
      });
      await lock(Project, project._id, 'Project');
      const found = await Milestone.findById(reachable._id);
      if (!found) throw notFound('Milestone');
      const from = found.status;
      if (from === status) return found;

      const approval = status === 'approved' || from === 'approved';
      if (approval ? !bills(req) : !canRunProject(req, project)) throw forbidden();
      if (status === 'approved' && from !== 'completed') throw conflict('NOT_COMPLETED', 'Only a completed milestone can be approved.');
      if (from === 'approved' && (await invoiceOf(found))) {
        throw conflict('MILESTONE_INVOICED', 'This milestone has an invoice. Delete or void the invoice first.');
      }
      if (!approval && CLOSED_PROJECT.includes((await Project.findById(project._id)).status)) {
        throw conflict('PROJECT_CLOSED', 'This project is closed. Reopen it first.');
      }
      found.status = status;
      await found.save();
      await auditMilestone('milestone.status_changed', found, { from, to: status });
      if (status === 'completed' && from === 'pending') {
        const approvers = await membersWith('erp.billing');
        await notify(req, approvers.map((m) => m.userId._id), 'erp.approval', `${found.name} in ${project.name} is complete and needs approval.`, linkTo(project));
      }
      return found;
    });
    res.json({ milestone: presentMilestone(milestone) });
  },
);
