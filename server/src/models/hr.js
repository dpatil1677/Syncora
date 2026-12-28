import mongoose from 'mongoose';
import { money, party, userRef } from './fields.js';
import { tenantModel } from './tenant-model.js';

const { ObjectId } = mongoose.Schema.Types;
const employeeRef = { type: ObjectId, ref: 'Employee', required: true };

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern'];
export const LEAVE_TYPES = ['annual', 'sick', 'casual', 'unpaid'];
/** Types that can have a yearly allowance. Unpaid leave is never limited. */
export const LIMITED_LEAVE = LEAVE_TYPES.filter((t) => t !== 'unpaid');
export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

/** A request that somebody other than the employee decides. */
const requestFields = {
  status: { type: String, enum: REQUEST_STATUSES, default: 'pending' },
  reason: { type: String, required: true },
  decidedById: { ...userRef, required: false, default: null },
  // Why it was rejected or withdrawn.
  note: { type: String, default: '' },
};

export const Employee = tenantModel(
  'Employee',
  {
    code: { type: String, required: true },
    // Empty until the person accepts their invitation.
    userId: { ...userRef, required: false, default: null },
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true },
    designation: { type: String, required: true },
    // Kept equal to the membership's department while the employee has an account.
    departmentId: { type: ObjectId, ref: 'Department', default: null },
    managerId: { type: ObjectId, ref: 'Employee', default: null },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'full_time' },
    joinedOn: { type: String, required: true },
    status: { type: String, enum: ['active', 'left'], default: 'active' },
    leftOn: { type: String, default: null },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    dateOfBirth: { type: String, default: null },
    emergencyName: { type: String, default: '' },
    emergencyPhone: { type: String, default: '' },
  },
  (s) => {
    s.index({ organizationId: 1, code: 1 }, { unique: true });
    s.index({ organizationId: 1, email: 1 }, { unique: true });
    s.index({ organizationId: 1, userId: 1 }, { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } });
    s.index({ organizationId: 1, managerId: 1 });
  },
);

/** One working day of one employee. `date` is the day they checked in. */
export const Attendance = tenantModel(
  'Attendance',
  {
    employeeId: employeeRef,
    date: { type: String, required: true },
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, default: null },
    corrected: { type: Boolean, default: false },
  },
  (s) => {
    s.index({ organizationId: 1, employeeId: 1, date: 1 }, { unique: true });
    s.index({ organizationId: 1, date: 1 });
  },
);

export const AttendanceCorrection = tenantModel(
  'AttendanceCorrection',
  {
    ...requestFields,
    employeeId: employeeRef,
    date: { type: String, required: true },
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, default: null },
  },
  (s) => {
    s.index({ organizationId: 1, employeeId: 1, date: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
    s.index({ organizationId: 1, status: 1, date: -1 });
  },
);

export const Leave = tenantModel(
  'Leave',
  {
    ...requestFields,
    employeeId: employeeRef,
    type: { type: String, enum: LEAVE_TYPES, required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    halfDay: { type: Boolean, default: false },
    // Working days, counted when it was requested and again when a holiday in it changes.
    days: { type: Number, required: true },
  },
  (s) => {
    s.index({ organizationId: 1, employeeId: 1, from: 1 });
    s.index({ organizationId: 1, status: 1, from: 1 });
  },
);

/** A day off for the whole company. */
export const Holiday = tenantModel('Holiday', { date: { type: String, required: true }, name: { type: String, required: true } }, (s) =>
  s.index({ organizationId: 1, date: 1 }, { unique: true }),
);

/** Days of each type everyone gets per calendar year. One per organization; null means no limit. */
export const LeavePolicy = tenantModel('LeavePolicy', Object.fromEntries(LIMITED_LEAVE.map((type) => [type, { type: Number, default: null, min: 0 }])), (s) =>
  s.index({ organizationId: 1 }, { unique: true }),
);

/** Days added to or taken from one employee's allowance for a year. */
export const LeaveAdjustment = tenantModel(
  'LeaveAdjustment',
  {
    employeeId: employeeRef,
    year: { type: Number, required: true },
    type: { type: String, enum: LIMITED_LEAVE, required: true },
    days: { type: Number, required: true },
    reason: { type: String, required: true },
  },
  (s) => s.index({ organizationId: 1, employeeId: 1, year: 1, type: 1 }, { unique: true }),
);

const payLine = { _id: false, name: { type: String, required: true }, amount: { ...money, required: true } };

/** Monthly pay of an employee from a month on, until a later one replaces it. */
export const Salary = tenantModel(
  'Salary',
  {
    employeeId: employeeRef,
    from: { type: String, required: true },
    currency: { type: String, required: true },
    earnings: [payLine],
    deductions: [payLine],
  },
  (s) => s.index({ organizationId: 1, employeeId: 1, from: 1 }, { unique: true }),
);

export const PAYROLL_STATUSES = ['draft', 'submitted', 'approved'];

/** The payroll of one month. Nothing about it changes after approval. */
export const Payroll = tenantModel(
  'Payroll',
  {
    period: { type: String, required: true },
    currency: { type: String, required: true },
    status: { type: String, enum: PAYROLL_STATUSES, default: 'draft' },
    submittedById: { ...userRef, required: false, default: null },
    approvedById: { ...userRef, required: false, default: null },
    approvedOn: { type: String, default: null },
    // Why it was sent back.
    note: { type: String, default: '' },
    // Employees without a slip, and why.
    missing: [{ _id: false, employeeId: { type: ObjectId, ref: 'Employee' }, name: String, reason: { type: String, enum: ['no_salary', 'other_currency'] } }],
    // The organization's details as printed on the slips, fixed at approval.
    issuer: party,
  },
  (s) => s.index({ organizationId: 1, period: 1 }, { unique: true }),
);

export const Payslip = tenantModel(
  'Payslip',
  {
    payrollId: { type: ObjectId, ref: 'Payroll', required: true },
    employeeId: employeeRef,
    period: { type: String, required: true },
    currency: { type: String, required: true },
    approved: { type: Boolean, default: false },
    employee: { name: String, code: String, designation: String, department: String },
    workingDays: { type: Number, required: true },
    paidDays: { type: Number, required: true },
    unpaidDays: { type: Number, required: true },
    // Past working days with neither attendance nor leave. For review only: pay does not depend on it.
    unrecordedDays: { type: Number, required: true },
    earnings: [payLine],
    deductions: [payLine],
    // One-off additions and deductions for this month.
    adjustments: [{ ...payLine, kind: { type: String, enum: ['earning', 'deduction'], required: true } }],
    gross: { ...money, required: true },
    totalDeductions: { ...money, required: true },
    // Negative when deductions exceed earnings, which blocks submission.
    net: { type: Number, required: true },
  },
  (s) => {
    s.index({ organizationId: 1, employeeId: 1, period: -1 }, { unique: true });
    s.index({ organizationId: 1, payrollId: 1 });
  },
);
