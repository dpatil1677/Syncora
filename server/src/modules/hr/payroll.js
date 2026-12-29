import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, forbidden, notFound } from '../../core/errors.js';
import { fieldProblem, issuerOf } from '../../core/line-items.js';
import { formatMonth } from '../../core/money.js';
import { lock, membersWith, notify, person } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Employee, Expense, Leave, Payroll, Payslip } from '../../models/index.js';
import { SALARIES } from '../../models/erp.js';
import { today } from './access.js';
import { monthBounds, overlapping } from './days.js';
import { calculatePayroll, isOutdated, payTotals, saveSlips } from './payroll-calc.js';
import { presentSlip } from './payslips.js';
import { assertNotOwnPay, lineAmount, lineName } from './salaries.js';

const adjustmentsBody = z.object({
  adjustments: z
    .array(z.object({ kind: z.enum(['earning', 'deduction']), name: lineName, amount: lineAmount }))
    .max(10, 'Use at most 10 adjustments'),
});
const statusBody = z.discriminatedUnion('status', [
  z.object({ status: z.literal('submitted') }),
  z.object({ status: z.literal('draft'), note: s.text(300).default('') }),
  z.object({ status: z.literal('approved'), recordExpense: z.boolean().default(true) }),
]);

const prepares = (req) => req.auth.permissions.includes('hr.salary');
const approves = (req) => req.auth.permissions.includes('hr.payroll.approve');
const read = can('hr.salary', 'hr.payroll.approve');
const link = (payroll) => `/app/hr/payroll/${payroll.id}`;
const audit = (event, payroll, metadata) =>
  recordAudit(`payroll.${event}`, { targetType: 'Payroll', targetId: payroll._id, metadata: { name: formatMonth(payroll.period), ...metadata } });

const totalsOf = async (ids) => {
  const rows = await Payslip.aggregate([
    { $match: { payrollId: { $in: ids } } },
    { $group: { _id: '$payrollId', employees: { $sum: 1 }, gross: { $sum: '$gross' }, deductions: { $sum: '$totalDeductions' }, net: { $sum: '$net' } } },
  ]);
  return new Map(rows.map(({ _id, ...totals }) => [String(_id), totals]));
};
const summary = (payroll, totals) => ({
  id: payroll.id,
  period: payroll.period,
  currency: payroll.currency,
  status: payroll.status,
  ...(totals.get(payroll.id) ?? { employees: 0, gross: 0, deductions: 0, net: 0 }),
});

/** Whether the caller may approve: not what they submitted themselves, unless nobody else could. */
export async function mayApprove(req, payroll) {
  const me = req.auth.user._id;
  if (!approves(req)) return false;
  if (!me.equals(payroll.submittedById?._id ?? payroll.submittedById)) return true;
  return (await membersWith('hr.payroll.approve')).every((m) => m.userId._id.equals(me));
}

async function detail(req, payroll) {
  await payroll.populate([{ path: 'submittedById', select: 'name' }, { path: 'approvedById', select: 'name' }]);
  const slips = await Payslip.find({ payrollId: payroll._id }).collation({ locale: 'en' }).sort('employee.name _id');
  // Last month's figure lets a reviewer notice what changed.
  const previous = await Payslip.aggregate([
    { $match: { employeeId: { $in: slips.map((p) => p.employeeId) }, approved: true, period: { $lt: payroll.period } } },
    { $sort: { period: 1 } },
    { $group: { _id: '$employeeId', net: { $last: '$net' } } },
  ]);
  const before = new Map(previous.map((p) => [String(p._id), p.net]));
  const [first, last] = monthBounds(payroll.period);
  return {
    payroll: {
      ...summary(payroll, await totalsOf([payroll._id])),
      note: payroll.note,
      submittedBy: person(payroll.submittedById),
      approvedBy: person(payroll.approvedById),
      approvedOn: payroll.approvedOn,
      missing: payroll.missing.map(({ employeeId, name, reason }) => ({ id: String(employeeId), name, reason })),
      undecidedLeave: payroll.status === 'draft' ? await Leave.countDocuments({ status: 'pending', ...overlapping(first, last) }) : 0,
      hasExpense: Boolean(await Expense.exists({ payrollId: payroll._id })),
      canPrepare: prepares(req),
      canApprove: payroll.status === 'submitted' && (await mayApprove(req, payroll)),
      canReturn: payroll.status === 'submitted' && (prepares(req) || approves(req)),
    },
    slips: slips.map((p) => ({ ...presentSlip(p), previousNet: before.get(String(p.employeeId)) ?? null })),
  };
}

const calculate = (req, { period, currency }) =>
  calculatePayroll({ period, currency, settings: req.auth.organization.settings, today: today(req) });

async function lockPayroll(id, status) {
  await lock(Payroll, id, 'Payroll');
  const payroll = await Payroll.findById(id);
  if (status && payroll.status !== status) throw conflict('PAYROLL_NOT_DRAFT', 'Only a draft payroll can change.');
  return payroll;
}

const router = Router();

router.get('/', read, validate({ query: s.pageQuery }), async (req, res) => {
  const { page, limit } = req.valid.query;
  const [items, total] = await Promise.all([
    Payroll.find().sort('-period').skip((page - 1) * limit).limit(limit),
    Payroll.countDocuments(),
  ]);
  const totals = await totalsOf(items.map((p) => p._id));
  res.json({ page, limit, total, items: items.map((p) => summary(p, totals)) });
});

router.post('/', can('hr.salary'), validate({ body: z.object({ period: s.month }) }), async (req, res) => {
  const { period } = req.valid.body;
  if (period > today(req).slice(0, 7)) throw fieldProblem('period', 'Choose this month or an earlier one');
  const { currency } = req.auth.organization.settings;
  const payroll = await inTransaction(async () => {
    if (await Payroll.exists({ period })) throw conflict('PAYROLL_EXISTS', `Payroll for ${formatMonth(period)} already exists.`);
    const [created] = await Payroll.create([{ period, currency }]);
    await saveSlips(created, await calculate(req, created));
    await audit('created', created);
    return created;
  });
  res.status(201).json(await detail(req, payroll));
});

router.get('/:id', read, validate({ params: s.idParams }), async (req, res) => {
  const payroll = await Payroll.findById(req.valid.params.id);
  if (!payroll) throw notFound('Payroll');
  res.json(await detail(req, payroll));
});

/** Picks up changed salaries, employees and leave. */
router.post('/:id/recalculate', can('hr.salary'), validate({ params: s.idParams }), async (req, res) => {
  const payroll = await inTransaction(async () => {
    const found = await lockPayroll(req.valid.params.id, 'draft');
    await saveSlips(found, await calculate(req, found));
    return found;
  });
  res.json(await detail(req, payroll));
});

/** Replaces one person's one-off additions and deductions for the month. */
router.put(
  '/:id/payslips/:slipId',
  can('hr.salary'),
  validate({ params: s.idParams.extend({ slipId: s.objectId }), body: adjustmentsBody }),
  async (req, res) => {
    const payroll = await inTransaction(async () => {
      const found = await lockPayroll(req.valid.params.id, 'draft');
      const slip = await Payslip.findOne({ _id: req.valid.params.slipId, payrollId: found._id });
      if (!slip) throw notFound('Salary slip');
      await assertNotOwnPay(req, await Employee.findById(slip.employeeId));
      slip.set(req.valid.body);
      slip.set(payTotals(slip));
      await slip.save();
      await audit('adjusted', found, { name: `${formatMonth(found.period)}, ${slip.employee.name}` });
      return found;
    });
    res.json(await detail(req, payroll));
  },
);

async function submit(req, payroll) {
  if (!prepares(req)) throw forbidden('FORBIDDEN', 'You cannot submit payroll.');
  if (payroll.status !== 'draft') throw conflict('PAYROLL_NOT_DRAFT', 'Only a draft payroll can be submitted.');
  const slips = await Payslip.find({ payrollId: payroll._id });
  if (!slips.length) throw conflict('PAYROLL_EMPTY', 'Nobody has a salary for this month yet.');
  const { slips: calculated } = await calculate(req, payroll);
  if (isOutdated(slips, calculated)) {
    throw conflict('PAYROLL_OUTDATED', 'Salaries, employees, leave or holidays changed since this was calculated. Recalculate and review it first.');
  }
  const negative = slips.filter((p) => p.net < 0).map((p) => p.employee.name);
  if (negative.length) throw conflict('NEGATIVE_PAY', `Deductions are more than earnings for ${negative.join(', ')}.`);
  payroll.set({ status: 'submitted', submittedById: req.auth.user._id, note: '' });
  await payroll.save();
  await audit('submitted', payroll);
  const approvers = (await membersWith('hr.payroll.approve')).map((m) => m.userId._id);
  await notify(req, approvers, 'payroll.submitted', `Payroll for ${formatMonth(payroll.period)} is waiting for approval.`, link(payroll));
}

async function sendBack(req, payroll, note) {
  if (payroll.status !== 'submitted') throw conflict('PAYROLL_NOT_SUBMITTED', 'Only a submitted payroll can be sent back.');
  // Someone who prepares payroll takes it back; an approver has to say what is wrong.
  if (!prepares(req) && !note) throw fieldProblem('note', 'Say what needs to change');
  const { submittedById } = payroll;
  payroll.set({ status: 'draft', submittedById: null, note });
  await payroll.save();
  await audit('returned', payroll);
  await notify(req, [submittedById], 'payroll.returned', `Payroll for ${formatMonth(payroll.period)} was sent back${note ? `: ${note}` : '.'}`, link(payroll));
}

async function approve(req, payroll, recordExpense) {
  if (!approves(req)) throw forbidden('FORBIDDEN', 'You cannot approve payroll.');
  if (payroll.status !== 'submitted') throw conflict('PAYROLL_NOT_SUBMITTED', 'Only a submitted payroll can be approved.');
  if (!(await mayApprove(req, payroll))) throw conflict('OWN_PAYROLL', 'Someone else has to approve the payroll you submitted.');
  const { user, organization } = req.auth;
  const date = today(req);
  const { submittedById } = payroll;
  payroll.set({ status: 'approved', approvedById: user._id, approvedOn: date, issuer: issuerOf(organization) });
  await payroll.save();
  await Payslip.updateMany({ payrollId: payroll._id }, { approved: true });
  const slips = await Payslip.find({ payrollId: payroll._id });
  const gross = slips.reduce((total, p) => total + p.gross, 0);
  if (recordExpense && gross > 0) {
    const [, last] = monthBounds(payroll.period);
    // Gross pay is the cost: what is deducted from the employee is still owed by the company.
    await Expense.create([
      {
        payrollId: payroll._id, description: `Payroll ${formatMonth(payroll.period)}`, category: SALARIES, amount: gross, currency: payroll.currency,
        spentOn: last < date ? last : date, submittedById, status: 'approved', decidedById: user._id,
      },
    ]);
  }
  await audit('approved', payroll);
  await notify(req, [submittedById], 'payroll.approved', `Payroll for ${formatMonth(payroll.period)} was approved.`, link(payroll));
  const users = await Employee.distinct('userId', { _id: { $in: slips.map((p) => p.employeeId) }, userId: { $ne: null } });
  await notify(req, users, 'payroll.slip', `Your salary slip for ${formatMonth(payroll.period)} is ready.`, '/app/hr/payslips');
}

router.patch('/:id/status', read, validate({ params: s.idParams, body: statusBody }), async (req, res) => {
  const { status, note, recordExpense } = req.valid.body;
  const payroll = await inTransaction(async () => {
    const found = await lockPayroll(req.valid.params.id);
    if (found.status === status) return found; // a repeated request changes nothing
    if (status === 'submitted') await submit(req, found);
    if (status === 'draft') await sendBack(req, found, note);
    if (status === 'approved') await approve(req, found, recordExpense);
    return found;
  });
  res.json(await detail(req, payroll));
});

router.delete('/:id', can('hr.salary'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const found = await lockPayroll(req.valid.params.id, 'draft');
    await Payslip.deleteMany({ payrollId: found._id });
    await Payroll.deleteOne({ _id: found._id });
    await audit('deleted', found);
  });
  res.status(204).end();
});

export default router;
