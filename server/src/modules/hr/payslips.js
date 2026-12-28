import { Router } from 'express';
import { sendPdf } from '../../core/document-pdf.js';
import { notFound } from '../../core/errors.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Payroll, Payslip } from '../../models/index.js';
import { myEmployee } from './access.js';
import { renderPayslip } from './payslip-pdf.js';
import { presentLines } from './salaries.js';

export const presentSlip = (p) => ({
  id: p.id,
  period: p.period,
  currency: p.currency,
  employee: { id: String(p.employeeId), name: p.employee.name, code: p.employee.code, designation: p.employee.designation },
  workingDays: p.workingDays,
  paidDays: p.paidDays,
  unpaidDays: p.unpaidDays,
  unrecordedDays: p.unrecordedDays,
  earnings: presentLines(p.earnings),
  deductions: presentLines(p.deductions),
  adjustments: p.adjustments.map(({ kind, name, amount }) => ({ kind, name, amount })),
  gross: p.gross,
  totalDeductions: p.totalDeductions,
  net: p.net,
});

const router = Router();

/** The caller's own slips, from approved payroll only. */
router.get('/', can('hr.self'), validate({ query: s.pageQuery }), async (req, res) => {
  const { page, limit } = req.valid.query;
  const me = await myEmployee(req);
  if (!me) return res.json({ page, limit, total: 0, items: [] });
  const filter = { employeeId: me._id, approved: true };
  const [items, total] = await Promise.all([
    Payslip.find(filter).sort('-period').skip((page - 1) * limit).limit(limit),
    Payslip.countDocuments(filter),
  ]);
  return res.json({ page, limit, total, items: items.map(presentSlip) });
});

/** A slip exists as a document only once its payroll is approved. */
router.get('/:id/pdf', can('hr.self', 'hr.salary', 'hr.payroll.approve'), validate({ params: s.idParams }), async (req, res) => {
  const { permissions } = req.auth;
  const slip = await Payslip.findOne({ _id: req.valid.params.id, approved: true });
  const all = permissions.includes('hr.salary') || permissions.includes('hr.payroll.approve');
  if (!slip || (!all && !(await myEmployee(req))?._id.equals(slip.employeeId))) throw notFound('Salary slip');
  const payroll = await Payroll.findById(slip.payrollId);
  sendPdf(res, `Salary-slip-${slip.period}-${slip.employee.code}`, await renderPayslip(slip, payroll));
});

export default router;
