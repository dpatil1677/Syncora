import { addDays } from '../../core/money.js';
import { Attendance, Employee, Leave, Payslip, Salary } from '../../models/index.js';
import { workCalendar } from './calendar.js';
import { countWorkingDays, datesBetween, monthBounds, overlapping } from './days.js';

/** amount * paid / working, rounded half up. Days come in halves, so doubling makes them whole. */
const prorate = (amount, paidDays, workingDays) => {
  if (workingDays === 0) return amount; // a month made up of holidays
  const divisor = BigInt(workingDays * 2);
  return Number((BigInt(amount) * BigInt(paidDays * 2) * 2n + divisor) / (divisor * 2n));
};
const sum = (lines) => lines.reduce((total, l) => total + l.amount, 0);
const later = (a, b) => (a > b ? a : b);
const earlier = (a, b) => (a < b ? a : b);

/** Gross, deductions and net from a slip's lines. */
export function payTotals({ earnings, deductions, adjustments }) {
  const gross = sum(earnings) + sum(adjustments.filter((a) => a.kind === 'earning'));
  const totalDeductions = sum(deductions) + sum(adjustments.filter((a) => a.kind === 'deduction'));
  return { gross, totalDeductions, net: gross - totalDeductions };
}

/**
 * Works out everybody's pay for a month from their salary, employment dates and approved
 * unpaid leave. Earnings are paid per working day. Deductions are fixed, but nothing is
 * deducted from someone with no paid days. Holidays are not working days, so they cost nobody pay.
 */
export async function calculatePayroll({ period, currency, settings, today }) {
  const [first, last] = monthBounds(period);
  const employees = await Employee.find({ joinedOn: { $lte: last }, $or: [{ leftOn: null }, { leftOn: { $gte: first } }] })
    .collation({ locale: 'en' })
    .sort('name _id')
    .populate('departmentId', 'name');
  const ids = employees.map((e) => e._id);
  const salaries = await Salary.find({ employeeId: { $in: ids }, from: { $lte: period } }).sort('from');
  const leaves = await Leave.find({ employeeId: { $in: ids }, status: 'approved', ...overlapping(first, last) });
  const attendance = await Attendance.find({ employeeId: { $in: ids }, date: { $gte: first, $lte: last } }).select('employeeId date');
  const calendar = await workCalendar(settings, first, last);
  const total = countWorkingDays(first, last, calendar);

  const slips = [];
  const missing = [];
  for (const employee of employees) {
    const own = (row) => row.employeeId.equals(employee._id);
    const salary = salaries.findLast(own);
    if (!salary || salary.currency !== currency) {
      missing.push({ employeeId: employee._id, name: employee.name, reason: salary ? 'other_currency' : 'no_salary' });
      continue;
    }
    const start = later(first, employee.joinedOn);
    const end = earlier(last, employee.leftOn ?? last);
    const ownLeaves = leaves.filter(own);
    const unpaidDays = ownLeaves
      .filter((l) => l.type === 'unpaid')
      .reduce((days, l) => days + countWorkingDays(later(start, l.from), earlier(end, l.to), calendar) * (l.halfDay ? 0.5 : 1), 0);
    const paidDays = countWorkingDays(start, end, calendar) - unpaidDays;
    const recorded = new Set(attendance.filter(own).map((a) => a.date));
    const unrecordedDays = datesBetween(start, earlier(end, addDays(today, -1))).filter(
      (d) => calendar.isWorking(d) && !recorded.has(d) && !ownLeaves.some((l) => l.from <= d && l.to >= d),
    ).length;
    slips.push({
      employeeId: employee._id,
      employee: { name: employee.name, code: employee.code, designation: employee.designation, department: employee.departmentId?.name ?? '' },
      workingDays: total,
      paidDays,
      unpaidDays,
      unrecordedDays,
      earnings: salary.earnings.map((l) => ({ name: l.name, amount: prorate(l.amount, paidDays, total) })),
      deductions: paidDays > 0 || total === 0 ? salary.deductions.map((l) => ({ name: l.name, amount: l.amount })) : [],
    });
  }
  return { slips, missing };
}

/** The part of a slip that decides pay, for telling whether anything changed since it was calculated. */
const essence = (slip) =>
  JSON.stringify([
    String(slip.employeeId), slip.employee.name, slip.employee.code, slip.employee.designation, slip.employee.department, slip.workingDays, slip.paidDays, slip.unpaidDays,
    slip.earnings.map((l) => [l.name, l.amount]), slip.deductions.map((l) => [l.name, l.amount]),
  ]);
export const isOutdated = (stored, calculated) => {
  const current = new Set(calculated.map(essence));
  return stored.length !== calculated.length || stored.some((slip) => !current.has(essence(slip)));
};

/** Replaces a draft's slips with newly calculated ones, keeping each person's adjustments. Run in a transaction. */
export async function saveSlips(payroll, { slips, missing }) {
  const existing = await Payslip.find({ payrollId: payroll._id });
  const adjustments = new Map(existing.map((p) => [String(p.employeeId), p.adjustments.map(({ kind, name, amount }) => ({ kind, name, amount }))]));
  await Payslip.deleteMany({ payrollId: payroll._id });
  await Payslip.insertMany(
    slips.map((slip) => {
      const full = { ...slip, adjustments: adjustments.get(String(slip.employeeId)) ?? [] };
      return { ...full, ...payTotals(full), payrollId: payroll._id, period: payroll.period, currency: payroll.currency };
    }),
  );
  payroll.missing = missing;
  await payroll.save();
}
