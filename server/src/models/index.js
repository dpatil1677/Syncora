import mongoose from 'mongoose';
import { SYSTEM_ROLES } from '../core/permissions.js';
import { caseInsensitive, tenantModel } from './tenant-model.js';

export { Activity, Contact, Customer, Deal, Lead, Quotation, Ticket, TicketReply } from './crm.js';
export { Attendance, AttendanceCorrection, Employee, Holiday, Leave, LeaveAdjustment, LeavePolicy, Payroll, Payslip, Salary } from './hr.js';
export { Candidate, Interview, Job, Offer } from './recruitment.js';
export { Expense, Invoice, Milestone, Payment, Project, Task } from './erp.js';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const timestamps = { timestamps: true };
/* ---------- Global collections: not owned by one organization ---------- */

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    status: { type: String, enum: ['pending', 'active', 'suspended'], default: 'pending', index: true },
    createdBy: { type: ObjectId, ref: 'User', required: true },
    contact: { email: String, phone: String, address: String, website: String },
    logoUrl: String,
    settings: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      currency: { type: String, default: 'INR' },
      // Days of the week, where 0 is Sunday.
      workingDays: { type: [Number], default: [1, 2, 3, 4, 5] },
      requireTwoStep: { type: Boolean, default: false },
    },
    // Bumped when administrators change, so concurrent changes conflict (see members service).
    adminRevision: { type: Number, default: 0 },
    // Last number used per document type.
    counters: {
      quotation: { type: Number, default: 0 },
      ticket: { type: Number, default: 0 },
      project: { type: Number, default: 0 },
      invoice: { type: Number, default: 0 },
      employee: { type: Number, default: 0 },
      offer: { type: Number, default: 0 },
    },
  },
  timestamps,
);
export const Organization = mongoose.model('Organization', organizationSchema);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    emailVerifiedAt: Date,
    // Google's permanent ID for the person, set at the first Google sign-in
    googleId: { type: String, unique: true, sparse: true },
    // Two-step verification. The selected-out parts never leave the server.
    twoStep: {
      enabledAt: { type: Date, default: null },
      secret: { type: String, select: false },
      pendingSecret: { type: String, select: false },
      recoveryHashes: { type: [String], select: false, default: undefined },
      // The newest code used, so that none works twice.
      lastStep: Number,
      failures: Number,
      failedSince: Date,
    },
    isSuperAdmin: { type: Boolean, default: false },
  },
  timestamps,
);
export const User = mongoose.model('User', userSchema);

const sessionSchema = new Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: ObjectId, ref: 'Organization', default: null },
    refreshHash: { type: String, required: true },
    previousHash: String,
    rotatedAt: Date,
    revokedAt: { type: Date, default: null },
    userAgent: String,
    ip: String,
    lastUsedAt: Date,
    // false: the cookie goes when the browser closes
    remember: { type: Boolean, default: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  timestamps,
);
export const Session = mongoose.model('Session', sessionSchema);

/** A demo request or message from the public site. */
const enquirySchema = new Schema(
  {
    kind: { type: String, enum: ['demo', 'contact'], required: true },
    status: { type: String, enum: ['new', 'contacted', 'closed'], default: 'new' },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    company: { type: String, required: true, trim: true },
    phone: String,
    teamSize: String,
    interests: { type: [String], default: undefined },
    message: String,
    // The time asked for, in the visitor's own time zone. Nothing is booked until someone confirms it.
    preferredDate: String,
    preferredTime: String,
    timezone: String,
  },
  timestamps,
);
enquirySchema.index({ status: 1, createdAt: -1 });
export const Enquiry = mongoose.model('Enquiry', enquirySchema);

const authTokenSchema = new Schema({
  userId: { type: ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: ['verify_email', 'reset_password'], required: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const AuthToken = mongoose.model('AuthToken', authTokenSchema);

/* ---------- Tenant collections: scoped by tenantPlugin ---------- */

export const Role = tenantModel(
  'Role',
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    systemKey: { type: String, enum: Object.keys(SYSTEM_ROLES), immutable: true },
    permissions: { type: [String], default: [] },
  },
  (s) => s.index({ organizationId: 1, name: 1 }, { unique: true, collation: caseInsensitive }),
);

export const Department = tenantModel(
  'Department',
  {
    name: { type: String, required: true, trim: true },
    managerId: { type: ObjectId, ref: 'Membership', default: null },
  },
  (s) => s.index({ organizationId: 1, name: 1 }, { unique: true, collation: caseInsensitive }),
);

export const Membership = tenantModel(
  'Membership',
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    roleId: { type: ObjectId, ref: 'Role', required: true },
    departmentId: { type: ObjectId, ref: 'Department', default: null },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  (s) => {
    s.index({ organizationId: 1, userId: 1 }, { unique: true });
    s.index({ organizationId: 1, roleId: 1 });
    s.index({ userId: 1 });
  },
);

export const Invitation = tenantModel(
  'Invitation',
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    roleId: { type: ObjectId, ref: 'Role', required: true },
    departmentId: { type: ObjectId, ref: 'Department', default: null },
    invitedBy: { type: ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true, unique: true },
    status: { type: String, enum: ['pending', 'accepted', 'revoked'], default: 'pending' },
    expiresAt: { type: Date, required: true },
  },
  (s) =>
    s.index(
      { organizationId: 1, email: 1 },
      { unique: true, partialFilterExpression: { status: 'pending' } },
    ),
);

export const Notification = tenantModel(
  'Notification',
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    type: { type: String, required: true },
    message: { type: String, required: true },
    link: String,
    readAt: { type: Date, default: null },
  },
  (s) => s.index({ organizationId: 1, userId: 1, createdAt: -1 }),
);

export const AuditLog = tenantModel(
  'AuditLog',
  {
    event: { type: String, required: true },
    actorId: { type: ObjectId, ref: 'User' },
    targetType: String,
    targetId: ObjectId,
    metadata: Schema.Types.Mixed,
    ip: String,
  },
  (s) => {
    s.index({ organizationId: 1, createdAt: -1 });
    const appendOnly = () => {
      throw new Error('The audit log is append-only.');
    };
    s.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete'], appendOnly);
    s.pre('save', function onlyInsert() {
      if (!this.isNew) appendOnly();
    });
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
