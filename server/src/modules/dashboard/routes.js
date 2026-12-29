import { Router } from 'express';
import { Activity, Deal, Department, Expense, Invitation, Invoice, Lead, Membership, Payment, Project, Task, Ticket } from '../../models/index.js';
import { byCurrency, difference } from '../../core/reporting.js';
import { peopleMetrics } from '../hr/metrics.js';
import { OPEN_STAGES } from '../../models/crm.js';
import { CLOSED_PROJECT } from '../../models/erp.js';
import { ownFilter } from '../crm/access.js';
import { projectFilter, viaProjects } from '../erp/access.js';
import { expensesToDecide } from '../erp/expenses.js';
import { stateFilter, today } from '../erp/invoice-view.js';
import { todayList } from './today.js';

const router = Router();

/** Sales figures over the records the caller can open. */
async function salesMetrics(req) {
  const own = ownFilter(req);
  const [activeLeads, openDeals, dealsWon, dealsLost, dueFollowUps, openTickets] = await Promise.all([
    Lead.countDocuments({ ...own, status: { $in: ['new', 'contacted', 'qualified'] } }),
    Deal.countDocuments({ ...own, stage: { $in: OPEN_STAGES } }),
    Deal.countDocuments({ ...own, stage: 'won' }),
    Deal.countDocuments({ ...own, stage: 'lost' }),
    Activity.countDocuments({
      ...(own.ownerId && { assigneeId: own.ownerId }),
      completedAt: null,
      type: { $ne: 'note' },
      dueAt: { $lte: new Date() },
    }),
    Ticket.countDocuments({ ...(own.ownerId && { assigneeId: own.ownerId }), status: { $ne: 'resolved' } }),
  ]);
  const closed = dealsWon + dealsLost;
  return {
    activeLeads,
    openDeals,
    dealsWon,
    dealsLost,
    winRate: closed ? Math.round((dealsWon / closed) * 100) : null,
    dueFollowUps,
    openTickets,
  };
}

/** Projects and tasks. People without projects get figures for their own tasks. */
async function deliveryMetrics(req) {
  const running = req.auth.permissions.includes('erp.projects') ? await viaProjects(req, { running: true }) : null;
  const open = { $and: [running ?? { assigneeId: req.auth.user._id }, { status: { $ne: 'done' } }] };
  const [openTasks, overdueTasks] = await Promise.all([
    Task.countDocuments(open),
    Task.countDocuments({ $and: [open, { dueDate: { $ne: null, $lt: today(req) } }] }),
  ]);
  if (!running) return { myOpenTasks: openTasks, myOverdueTasks: overdueTasks };
  const activeProjects = await Project.countDocuments({
    $and: [projectFilter(req, { running: true }), { status: { $nin: CLOSED_PROJECT } }],
  });
  return { activeProjects, openTasks, overdueTasks };
}

const sumByCurrency = async (Model, filter, field) => {
  const rows = await Model.aggregate([{ $match: filter }, { $group: { _id: '$currency', amount: { $sum: field } } }]);
  return byCurrency(rows.map(({ _id, amount }) => ({ currency: _id, amount })));
};
const thisMonth = (now) => ({ $gte: `${now.slice(0, 7)}-01`, $lte: now });

/** Billing across the organization. Amounts are listed per currency and never added together. */
async function billingMetrics(req) {
  const now = today(req);
  const [outstanding, receivedThisMonth, overdueInvoices, draftInvoices] = await Promise.all([
    sumByCurrency(Invoice, stateFilter('outstanding', now), '$balance'),
    sumByCurrency(Payment, { reversedAt: null, receivedOn: thisMonth(now) }, '$amount'),
    Invoice.countDocuments(stateFilter('overdue', now)),
    Invoice.countDocuments({ status: 'draft' }),
  ]);
  return { outstanding, receivedThisMonth, overdueInvoices, draftInvoices };
}

/** Costs for whoever approves them, and the margin for whoever sees reports. */
async function costMetrics(req) {
  const { permissions } = req.auth;
  const now = today(req);
  const figures = {};
  const waiting = await expensesToDecide(req);
  if (waiting) {
    figures.expensesToApprove = await Expense.countDocuments(waiting);
  }
  if (permissions.includes('erp.reports')) {
    const [invoiced, costs] = await Promise.all([
      sumByCurrency(Invoice, { status: 'issued', issuedOn: thisMonth(now) }, '$subtotal'),
      sumByCurrency(Expense, { status: 'approved', spentOn: thisMonth(now) }, '$amount'),
    ]);
    figures.expensesThisMonth = costs;
    figures.marginThisMonth = difference(invoiced, costs);
  }
  return figures;
}

/** Returns only the figures the caller is allowed to see. */
router.get('/', async (req, res) => {
  const { permissions } = req.auth;
  const metrics = {};
  if (permissions.includes('members.read')) {
    metrics.activeMembers = await Membership.countDocuments({ status: 'active' });
  }
  if (permissions.includes('members.invite')) {
    metrics.pendingInvitations = await Invitation.countDocuments({ status: 'pending', expiresAt: { $gt: new Date() } });
  }
  if (permissions.includes('departments.read')) {
    metrics.departments = await Department.countDocuments();
  }
  const sales = permissions.includes('crm.read') ? await salesMetrics(req) : undefined;
  const delivery =
    permissions.includes('erp.projects') || permissions.includes('erp.tasks') ? await deliveryMetrics(req) : undefined;
  const billing = permissions.includes('erp.billing') ? await billingMetrics(req) : undefined;
  res.json({ metrics, sales, delivery, billing, costs: await costMetrics(req), people: await peopleMetrics(req) });
});

/** What is waiting for the caller personally. Loaded apart from the figures, so neither holds up the other. */
router.get('/today', async (req, res) => {
  res.json(await todayList(req));
});

export default router;
