import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { formatMonth } from '../../core/money.js';
import { lock, membersWith } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Employee, Payslip, Salary } from '../../models/index.js';

export const lineName = z.string().trim().min(1, 'Enter a name').max(60, 'Use at most 60 characters');
export const lineAmount = s.money.min(1, 'Enter an amount above 0').max(1e11, 'This amount is too large');
/** Named amounts, each name once. */
export const payLines = z
  .array(z.object({ name: lineName, amount: lineAmount }))
  .max(15, 'Use at most 15 lines')
  .superRefine((items, ctx) => {
    const names = items.map((i) => i.name.toLowerCase());
    names.forEach((name, i) => {
      if (names.indexOf(name) !== i) ctx.addIssue({ code: 'custom', path: [i, 'name'], message: 'This name is already used' });
    });
  });
const body = z.object({ from: s.month, earnings: payLines.min(1, 'Add at least one earning'), deductions: payLines.default([]) });
export const presentLines = (list) => list.map(({ name, amount }) => ({ name, amount }));
const present = (v) => ({ id: v.id, from: v.from, currency: v.currency, earnings: presentLines(v.earnings), deductions: presentLines(v.deductions) });

/** Nobody changes their own pay, unless the company has no one else who prepares payroll. */
export async function assertNotOwnPay(req, employee) {
  if (!employee.userId || !req.auth.user._id.equals(employee.userId)) return;
  const others = (await membersWith('hr.salary')).some((m) => !m.userId._id.equals(req.auth.user._id));
  if (others) throw conflict('OWN_SALARY', 'Someone else who prepares payroll has to change your own pay.');
}

const router = Router();
router.use(can('hr.salary'));

/** Every salary an employee has had, newest first. */
router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  const employee = await Employee.findById(req.valid.params.id);
  if (!employee) throw notFound('Employee');
  const items = await Salary.find({ employeeId: employee._id }).sort('-from');
  res.json({ items: items.map(present) });
});

/** Sets the salary from a month on. Months that were already paid cannot change. */
router.put('/:id', validate({ params: s.idParams, body }), async (req, res) => {
  const { from, earnings, deductions } = req.valid.body;
  const salary = await inTransaction(async () => {
    await lock(Employee, req.valid.params.id, 'Employee');
    const employee = await Employee.findById(req.valid.params.id);
    await assertNotOwnPay(req, employee);
    if (from < employee.joinedOn.slice(0, 7)) throw fieldProblem('from', 'Choose a month after they joined');
    const paid = await Payslip.findOne({ employeeId: employee._id, approved: true, period: { $gte: from } }).sort('-period');
    if (paid) throw fieldProblem('from', `${formatMonth(paid.period)} is already paid. Choose a later month.`);
    const values = { earnings, deductions, currency: req.auth.organization.settings.currency };
    const saved = await Salary.findOneAndUpdate({ employeeId: employee._id, from }, values, { upsert: true, returnDocument: 'after' });
    // Without amounts, because the audit log has more readers than salaries do.
    await recordAudit('salary.set', { targetType: 'Employee', targetId: employee._id, metadata: { name: `${employee.name}, from ${formatMonth(from)}` } });
    return saved;
  });
  res.json({ salary: present(salary) });
});

export default router;
