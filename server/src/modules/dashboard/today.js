import { addDays, startOfDay } from '../../core/money.js';
import { person } from '../../core/records.js';
import { Activity, AttendanceCorrection, Expense, Interview, Leave, Payroll, Project, Task } from '../../models/index.js';
import { CLOSED_PROJECT } from '../../models/erp.js';
import { expensesToDecide } from '../erp/expenses.js';
import { today } from '../erp/invoice-view.js';
import { toDecideFilter } from '../hr/access.js';
import { interviewsFor } from '../hr/interviews.js';
import { mayApprove } from '../hr/payroll.js';

/** How many of each kind are listed. The total says how many there are. */
const SHOWN = 6;

/** The caller's own tasks due by today. Tasks of a closed project cannot change, so they are left out. */
async function dueTasks(req, date) {
  const due = { assigneeId: req.auth.user._id, status: { $ne: 'done' }, dueDate: { $ne: null, $lte: date } };
  const open = await Project.distinct('_id', { _id: { $in: await Task.distinct('projectId', due) }, status: { $nin: CLOSED_PROJECT } });
  const filter = { ...due, projectId: { $in: open } };
  const [items, total] = await Promise.all([
    Task.find(filter).sort('dueDate _id').limit(SHOWN).populate('projectId', 'name'),
    Task.countDocuments(filter),
  ]);
  return {
    total,
    items: items.map((t) => ({
      id: t.id,
      title: t.title,
      project: t.projectId.name,
      dueDate: t.dueDate,
      overdue: t.dueDate < date,
      priority: t.priority,
      status: t.status,
    })),
  };
}

/** Calls, meetings and follow-ups planned for the caller, up to the end of today where the company is. */
async function dueFollowUps(req, date) {
  const now = new Date();
  const tomorrow = startOfDay(addDays(date, 1), req.auth.organization.settings.timezone);
  const filter = { assigneeId: req.auth.user._id, completedAt: null, type: { $ne: 'note' }, dueAt: { $ne: null, $lt: tomorrow } };
  const refs = [{ path: 'leadId', select: 'name' }, { path: 'dealId', select: 'title' }, { path: 'customerId', select: 'name' }];
  const [items, total] = await Promise.all([
    Activity.find(filter).sort('dueAt _id').limit(SHOWN).populate(refs),
    Activity.countDocuments(filter),
  ]);
  return {
    total,
    items: items.map((a) => ({
      id: a.id,
      type: a.type,
      subject: a.subject,
      dueAt: a.dueAt,
      overdue: a.dueAt < now,
      about: aboutOf(a),
    })),
  };
}

const aboutOf = ({ leadId, dealId, customerId }) => {
  if (leadId) return { type: 'lead', id: leadId.id, name: leadId.name };
  if (dealId) return { type: 'deal', id: dealId.id, name: dealId.title };
  return customerId ? { type: 'customer', id: customerId.id, name: customerId.name } : null;
};

/** Interviews the caller holds today, and earlier ones still without a result. Null when there are none, as few people hold any. */
async function dueInterviews(req, date) {
  const { timezone } = req.auth.organization.settings;
  const filter = { interviewerId: req.auth.user._id, status: 'scheduled', at: { $lt: startOfDay(addDays(date, 1), timezone) } };
  const [items, total] = await Promise.all([interviewsFor(filter, SHOWN), Interview.countDocuments(filter)]);
  const midnight = startOfDay(date, timezone);
  return total ? { total, items: items.map(({ id, at, place, candidate, job }) => ({ id, at, place, candidate, job, overdue: at < midnight })) } : null;
}

const waiting = async (Model, filter, refs, present) => {
  if (!filter) return { total: 0, items: [] };
  const [rows, total] = await Promise.all([
    Model.find(filter).sort('createdAt _id').limit(SHOWN).populate(refs),
    Model.countDocuments(filter),
  ]);
  return { total, items: rows.map((r) => ({ id: r.id, since: r.createdAt, ...present(r) })) };
};

/** Requests the caller can decide. Null when they never decide any. */
async function approvals(req) {
  const { permissions } = req.auth;
  const [requests, expenses] = await Promise.all([toDecideFilter(req), expensesToDecide(req)]);
  const paysOut = permissions.includes('hr.payroll.approve');
  if (!requests && !expenses && !paysOut) return null;

  const employee = { path: 'employeeId', select: 'name' };
  const lists = await Promise.all([
    waiting(Leave, requests, employee, (l) => ({ kind: 'leave', person: person(l.employeeId)?.name, from: l.from, to: l.to, halfDay: l.halfDay })),
    waiting(AttendanceCorrection, requests, employee, (c) => ({ kind: 'correction', person: person(c.employeeId)?.name, date: c.date })),
    waiting(Expense, expenses, { path: 'submittedById', select: 'name' }, (e) => ({
      kind: 'expense', person: person(e.submittedById)?.name, description: e.description, amount: e.amount, currency: e.currency,
    })),
  ]);
  if (paysOut) {
    const rows = await Payroll.find({ status: 'submitted' }).sort('updatedAt');
    const mine = await Promise.all(rows.map((p) => mayApprove(req, p)));
    const items = rows.filter((_, i) => mine[i]).map((p) => ({ id: p.id, since: p.updatedAt, kind: 'payroll', period: p.period }));
    lists.push({ total: items.length, items });
  }
  return {
    total: lists.reduce((sum, l) => sum + l.total, 0),
    // The longest wait comes first.
    items: lists.flatMap((l) => l.items).sort((a, b) => a.since - b.since).slice(0, SHOWN),
  };
}

/** Work waiting for the caller. A part they never have work in is null. */
export async function todayList(req) {
  const { permissions } = req.auth;
  const date = today(req);
  const [interviews, tasks, followUps, decisions] = await Promise.all([
    permissions.includes('hr.self') || permissions.includes('hr.recruit') ? dueInterviews(req, date) : null,
    permissions.includes('erp.tasks') || permissions.includes('erp.projects') ? dueTasks(req, date) : null,
    permissions.includes('crm.read') ? dueFollowUps(req, date) : null,
    approvals(req),
  ]);
  return { date, interviews, tasks, followUps, approvals: decisions };
}
