import mongoose from 'mongoose';
import { lineItemFields, money, party, userRef } from './fields.js';
import { tenantModel } from './tenant-model.js';

const { ObjectId } = mongoose.Schema.Types;

export const PROJECT_STATUSES = ['planned', 'active', 'on_hold', 'completed', 'cancelled'];
export const CLOSED_PROJECT = ['completed', 'cancelled'];
export const MILESTONE_STATUSES = ['pending', 'completed', 'approved'];
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done'];
export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const PAYMENT_METHODS = ['bank_transfer', 'upi', 'card', 'cash', 'cheque', 'other'];
export const EXPENSE_CATEGORIES = ['contractors', 'software', 'equipment', 'travel', 'office', 'marketing', 'other'];
/** Created only by approving a payroll. */
export const SALARIES = 'salaries';
export const EXPENSE_STATUSES = ['pending', 'approved', 'rejected'];

export const Project = tenantModel(
  'Project',
  {
    number: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    dealId: { type: ObjectId, ref: 'Deal', required: true },
    customerId: { type: ObjectId, ref: 'Customer', required: true },
    managerId: userRef,
    status: { type: String, enum: PROJECT_STATUSES, default: 'planned' },
    startDate: { type: String, default: null },
    dueDate: { type: String, default: null },
    // Copied from the deal, which cannot change while the project exists.
    value: { ...money, required: true },
    currency: { type: String, required: true },
  },
  (s) => {
    s.index({ organizationId: 1, number: 1 }, { unique: true });
    // One project per deal, so a repeated request can never start the same work twice.
    s.index({ organizationId: 1, dealId: 1 }, { unique: true });
    s.index({ organizationId: 1, managerId: 1, status: 1 });
    s.index({ organizationId: 1, customerId: 1 });
  },
);

export const Milestone = tenantModel(
  'Milestone',
  {
    projectId: { type: ObjectId, ref: 'Project', required: true },
    name: { type: String, required: true },
    dueDate: { type: String, default: null },
    // What to bill before tax. Null when the milestone is not billed.
    amount: { ...money, default: null },
    status: { type: String, enum: MILESTONE_STATUSES, default: 'pending' },
  },
  (s) => s.index({ organizationId: 1, projectId: 1, dueDate: 1 }),
);

export const Task = tenantModel(
  'Task',
  {
    projectId: { type: ObjectId, ref: 'Project', required: true },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    assigneeId: userRef,
    dueDate: { type: String, default: null },
    priority: { type: String, enum: TASK_PRIORITIES, default: 'normal' },
    status: { type: String, enum: TASK_STATUSES, default: 'todo' },
  },
  (s) => {
    s.index({ organizationId: 1, projectId: 1 });
    s.index({ organizationId: 1, assigneeId: 1, status: 1, dueDate: 1 });
  },
);

export const Invoice = tenantModel(
  'Invoice',
  {
    // Given when the invoice is issued, so deleted drafts leave no gaps.
    number: { type: String, default: null },
    projectId: { type: ObjectId, ref: 'Project', required: true },
    customerId: { type: ObjectId, ref: 'Customer', required: true },
    milestoneId: { type: ObjectId, ref: 'Milestone', default: null },
    status: { type: String, enum: ['draft', 'issued', 'void'], default: 'draft' },
    currency: { type: String, required: true },
    ...lineItemFields,
    // Still owed. Only issued invoices have one, and only payments change it.
    balance: { ...money, default: 0 },
    dueDate: { type: String, required: true },
    notes: { type: String, default: '' },
    // Copied when the invoice is issued. Later edits to either party do not alter it.
    issuer: { type: party, default: null },
    recipient: { type: party, default: null },
    issuedOn: { type: String, default: null },
    voidReason: { type: String, default: '' },
  },
  (s) => {
    s.index({ organizationId: 1, number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'string' } } });
    s.index({ organizationId: 1, projectId: 1 });
    s.index({ organizationId: 1, customerId: 1 });
    s.index({ organizationId: 1, status: 1, dueDate: 1 });
  },
);

/** Money received. A mistaken receipt is reversed, never edited or deleted. */
export const Payment = tenantModel(
  'Payment',
  {
    invoiceId: { type: ObjectId, ref: 'Invoice', required: true },
    // Chosen by the client per receipt, so a repeated request is recorded once.
    requestKey: { type: String, required: true },
    amount: { ...money, required: true },
    currency: { type: String, required: true },
    receivedOn: { type: String, required: true },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    reference: { type: String, default: '' },
    recordedById: userRef,
    reversedAt: { type: Date, default: null },
    reversalReason: { type: String, default: '' },
  },
  (s) => {
    s.index({ organizationId: 1, requestKey: 1 }, { unique: true });
    s.index({ organizationId: 1, invoiceId: 1 });
    s.index({ organizationId: 1, receivedOn: -1 });
  },
);

/** A cost of a project, or of the business when it has no project. Only approved ones count in reports. */
export const Expense = tenantModel(
  'Expense',
  {
    projectId: { type: ObjectId, ref: 'Project', default: null },
    description: { type: String, required: true },
    category: { type: String, enum: [...EXPENSE_CATEGORIES, SALARIES], required: true },
    amount: { ...money, required: true },
    currency: { type: String, required: true },
    spentOn: { type: String, required: true },
    submittedById: userRef,
    status: { type: String, enum: EXPENSE_STATUSES, default: 'pending' },
    decidedById: { ...userRef, required: false, default: null },
    // Why it was rejected, or why an approval was withdrawn.
    note: { type: String, default: '' },
    // The payroll this is the cost of. The unique index keeps it to one expense per payroll.
    payrollId: { type: ObjectId, ref: 'Payroll' },
  },
  (s) => {
    s.index({ organizationId: 1, payrollId: 1 }, { unique: true, partialFilterExpression: { payrollId: { $type: 'objectId' } } });
    s.index({ organizationId: 1, status: 1, spentOn: -1 });
    s.index({ organizationId: 1, projectId: 1 });
    s.index({ organizationId: 1, submittedById: 1 });
  },
);
