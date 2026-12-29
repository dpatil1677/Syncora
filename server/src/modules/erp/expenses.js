import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { decimal, exportable, sendCsv } from '../../core/csv.js';
import { inTransaction } from '../../core/db.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { formatMoney } from '../../core/money.js';
import { lock, membersWith, notify, person, searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Expense, Project } from '../../models/index.js';
import { EXPENSE_CATEGORIES, EXPENSE_STATUSES, SALARIES } from '../../models/erp.js';
import { findProject, viaProjects } from './access.js';
import { today } from './invoice-view.js';

const body = z.object({
  description: z.string().trim().min(2, 'Enter at least 2 characters').max(300),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: s.money.min(1, 'Enter an amount above 0'),
  spentOn: s.calendarDate,
  projectId: s.objectId.nullable().default(null),
});
const reason = s.text(300).min(1, 'Give a reason');
const decisionBody = z.discriminatedUnion('status', [
  z.object({ status: z.literal('approved') }),
  z.object({ status: z.literal('rejected'), note: reason }),
  // Withdraws an approval, so a mistake can be corrected.
  z.object({ status: z.literal('pending'), note: reason }),
]);

const approves = (req) => req.auth.permissions.includes('erp.expenses.approve');
const isMine = (req, expense) => req.auth.user._id.equals(expense.submittedById?._id ?? expense.submittedById);

export const expenseRefs = [
  { path: 'submittedById', select: 'name' },
  { path: 'decidedById', select: 'name' },
];
const refs = [...expenseRefs, { path: 'projectId', select: 'name' }];

export const presentExpense = (e, req) => ({
  id: e.id,
  description: e.description,
  category: e.category,
  amount: e.amount,
  currency: e.currency,
  spentOn: e.spentOn,
  status: e.status,
  note: e.note,
  submittedBy: person(e.submittedById),
  decidedBy: person(e.decidedById),
  project: e.projectId?.name ? { id: e.projectId.id, name: e.projectId.name } : null,
  isPayroll: Boolean(e.payrollId),
  canEdit: isMine(req, e) && e.status !== 'approved' && req.auth.permissions.includes('erp.expenses'),
  canDecide: approves(req) && !e.payrollId,
});
const respond = async (expense, req) => {
  await expense.populate(refs);
  return { expense: presentExpense(expense, req) };
};
const audit = (event, expense, metadata) =>
  recordAudit(event, {
    targetType: 'Expense',
    targetId: expense._id,
    metadata: { name: expense.description, amount: formatMoney(expense.amount, expense.currency), ...metadata },
  });

/** Own expenses and those of projects the caller runs. Approvers see all of them. */
async function expenseFilter(req) {
  if (approves(req)) return {};
  const own = { submittedById: req.auth.user._id };
  const running = await viaProjects(req, { running: true });
  return running ? { $or: [own, running] } : own;
}

/** Whether the caller is the only approver, who then has to decide their own expenses too. */
const approvesAlone = async (req) => (await membersWith('erp.expenses.approve')).every((m) => m.userId._id.equals(req.auth.user._id));

/** Pending expenses the caller can decide, or null when they decide none. */
export async function expensesToDecide(req) {
  if (!approves(req)) return null;
  return { status: 'pending', ...(!(await approvesAlone(req)) && { submittedById: { $ne: req.auth.user._id } }) };
}

/** Locks an expense the caller can see, so an edit and a decision cannot overlap. */
async function lockExpense(req, id) {
  const reachable = await Expense.findOne({ $and: [{ _id: id }, await expenseFilter(req)] });
  if (!reachable) throw notFound('Expense');
  await lock(Expense, reachable._id, 'Expense');
  return Expense.findById(reachable._id);
}
async function lockOwn(req, id) {
  const expense = await lockExpense(req, id);
  if (!isMine(req, expense)) throw conflict('NOT_YOUR_EXPENSE', 'Only the person who submitted this expense can change it.');
  if (expense.status === 'approved') throw conflict('EXPENSE_APPROVED', 'An approved expense cannot change. Ask for the approval to be withdrawn.');
  return expense;
}

/** Checks the project, locks it against deletion, and returns the currency its costs are kept in. */
async function currencyFor(req, projectId) {
  if (!projectId) return req.auth.organization.settings.currency;
  const project = await findProject(req, projectId).catch((err) => {
    throw err.status === 404 ? badRequest('INVALID_PROJECT', 'Choose a project you can open.') : err;
  });
  await lock(Project, project._id, 'Project');
  return project.currency;
}

function checkDate(req) {
  if (req.valid.body.spentOn > today(req)) throw fieldProblem('spentOn', 'Choose today or an earlier date');
}
async function askForApproval(req, expense) {
  const approvers = await membersWith('erp.expenses.approve');
  const message = `${req.auth.user.name} submitted an expense of ${formatMoney(expense.amount, expense.currency)}: ${expense.description}`;
  await notify(req, approvers.map((m) => m.userId._id), 'erp.approval', message, '/app/erp/expenses');
}

const router = Router();

router.get(
  '/',
  can('erp.expenses', 'erp.expenses.approve'),
  validate({
    query: s.pageQuery.extend({
      ...exportable,
      q: s.text(100).default(''),
      status: z.enum(EXPENSE_STATUSES).optional(),
      category: z.enum([...EXPENSE_CATEGORIES, SALARIES]).optional(),
    }),
  }),
  async (req, res) => {
    const { page, limit, q, status, category, format } = req.valid.query;
    const filter = {
      $and: [await expenseFilter(req), searchFilter(q, ['description']), status ? { status } : {}, category ? { category } : {}],
    };
    if (format === 'csv') {
      return sendCsv(req, res, 'expenses', Expense.find(filter).sort('-spentOn -_id').populate(refs), {
        Date: (e) => e.spentOn, Description: (e) => e.description, Category: (e) => e.category, Project: (e) => e.projectId?.name, Amount: (e) => decimal(e.amount, e.currency), Currency: (e) => e.currency, Status: (e) => e.status,
        'Submitted by': (e) => e.submittedById?.name, 'Decided by': (e) => e.decidedById?.name, Note: (e) => e.note,
      });
    }
    const [items, total] = await Promise.all([
      Expense.find(filter).sort('-spentOn -_id').skip((page - 1) * limit).limit(limit).populate(refs),
      Expense.countDocuments(filter),
    ]);
    return res.json({ page, limit, total, items: items.map((e) => presentExpense(e, req)) });
  },
);

router.post('/', can('erp.expenses'), validate({ body }), async (req, res) => {
  checkDate(req);
  const expense = await inTransaction(async () => {
    const currency = await currencyFor(req, req.valid.body.projectId);
    const [created] = await Expense.create([{ ...req.valid.body, currency, submittedById: req.auth.user._id }]);
    await audit('expense.submitted', created);
    await askForApproval(req, created);
    return created;
  });
  res.status(201).json(await respond(expense, req));
});

/** Changes a pending expense, or corrects a rejected one and submits it again. */
router.put('/:id', can('erp.expenses'), validate({ params: s.idParams, body }), async (req, res) => {
  checkDate(req);
  const expense = await inTransaction(async () => {
    const found = await lockOwn(req, req.valid.params.id);
    const resubmitted = found.status === 'rejected';
    const currency = await currencyFor(req, req.valid.body.projectId);
    found.set({ ...req.valid.body, currency, status: 'pending', decidedById: null, note: '' });
    await found.save();
    await audit(resubmitted ? 'expense.resubmitted' : 'expense.updated', found);
    if (resubmitted) await askForApproval(req, found);
    return found;
  });
  res.json(await respond(expense, req));
});

router.delete('/:id', can('erp.expenses'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const found = await lockOwn(req, req.valid.params.id);
    await Expense.deleteOne({ _id: found._id });
    await audit('expense.deleted', found);
  });
  res.status(204).end();
});

router.patch('/:id/decision', can('erp.expenses.approve'), validate({ params: s.idParams, body: decisionBody }), async (req, res) => {
  const { status, note = '' } = req.valid.body;
  const expense = await inTransaction(async () => {
    const found = await lockExpense(req, req.valid.params.id);
    if (found.payrollId) throw conflict('PAYROLL_EXPENSE', 'This cost belongs to an approved payroll, so it cannot change here.');
    if (found.status === status) return found;
    const withdrawing = status === 'pending';
    if (withdrawing ? found.status !== 'approved' : found.status !== 'pending') {
      throw conflict('ALREADY_DECIDED', 'This expense was already decided. Reload the page to see its status.');
    }
    // A company with a single approver would otherwise never get its costs approved.
    if (status === 'approved' && isMine(req, found) && !(await approvesAlone(req))) {
      throw conflict('OWN_EXPENSE', 'Someone else has to approve your own expense.');
    }
    found.set({ status, note, decidedById: withdrawing ? null : req.auth.user._id });
    await found.save();
    const event = withdrawing ? 'approval_withdrawn' : status;
    await audit(`expense.${event}`, found, note && { reason: note });
    const outcome = withdrawing ? 'is waiting for approval again' : `was ${status}`;
    await notify(req, [found.submittedById], 'erp.decision', `Your expense ${found.description} ${outcome}.`, '/app/erp/expenses');
    return found;
  });
  res.json(await respond(expense, req));
});

export default router;
