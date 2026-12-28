import mongoose from 'mongoose';
import { lineItemFields, money, party, userRef as owner } from './fields.js';
import { tenantModel } from './tenant-model.js';

const { ObjectId } = mongoose.Schema.Types;

export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'unqualified', 'converted'];
export const OPEN_STAGES = ['qualification', 'proposal', 'negotiation'];
export const DEAL_STAGES = [...OPEN_STAGES, 'won', 'lost'];
export const ACTIVITY_TYPES = ['call', 'meeting', 'follow_up', 'note'];
export const QUOTATION_STATUSES = ['draft', 'sent', 'accepted', 'rejected'];

export const TICKET_STATUSES = ['open', 'in_progress', 'waiting', 'resolved'];
export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const REPLY_KINDS = ['from_customer', 'to_customer', 'internal'];

export const Lead = tenantModel(
  'Lead',
  {
    name: { type: String, required: true },
    company: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    source: { type: String, default: '' },
    requirements: { type: String, default: '' },
    budget: { ...money, default: null },
    currency: { type: String, required: true },
    status: { type: String, enum: LEAD_STATUSES, default: 'new' },
    ownerId: owner,
  },
  (s) => {
    s.index({ organizationId: 1, updatedAt: -1 });
    s.index({ organizationId: 1, createdAt: 1 });
    s.index({ organizationId: 1, ownerId: 1, status: 1 });
  },
);

export const Customer = tenantModel(
  'Customer',
  {
    name: { type: String, required: true },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    website: { type: String, default: '' },
    address: { type: String, default: '' },
    ownerId: owner,
  },
  (s) => {
    s.index({ organizationId: 1, name: 1 });
    s.index({ organizationId: 1, ownerId: 1 });
  },
);

export const Contact = tenantModel(
  'Contact',
  {
    customerId: { type: ObjectId, ref: 'Customer', required: true },
    name: { type: String, required: true },
    title: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
  },
  (s) => s.index({ organizationId: 1, customerId: 1 }),
);

export const Deal = tenantModel(
  'Deal',
  {
    title: { type: String, required: true },
    // A deal starts from a lead or an existing customer. Winning it always leaves a customer.
    leadId: { type: ObjectId, ref: 'Lead', default: null },
    customerId: { type: ObjectId, ref: 'Customer', default: null },
    ownerId: owner,
    amount: { ...money, required: true },
    currency: { type: String, required: true },
    stage: { type: String, enum: DEAL_STAGES, default: 'qualification' },
    probability: { type: Number, min: 0, max: 100, required: true },
    expectedCloseDate: { type: String, default: null },
    lostReason: { type: String, default: '' },
    closedAt: { type: Date, default: null },
  },
  (s) => {
    s.index({ organizationId: 1, stage: 1, updatedAt: -1 });
    s.index({ organizationId: 1, ownerId: 1 });
    s.index({ organizationId: 1, customerId: 1 });
    s.index({ organizationId: 1, closedAt: 1 });
    // One deal per lead, so a repeated conversion can never count the same business twice.
    s.index({ organizationId: 1, leadId: 1 }, { unique: true, partialFilterExpression: { leadId: { $type: 'objectId' } } });
  },
);

export const Activity = tenantModel(
  'Activity',
  {
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    subject: { type: String, required: true },
    notes: { type: String, default: '' },
    dueAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    remindedAt: { type: Date, default: null },
    assigneeId: owner,
    // Exactly one of these is set.
    leadId: { type: ObjectId, ref: 'Lead', default: null },
    dealId: { type: ObjectId, ref: 'Deal', default: null },
    customerId: { type: ObjectId, ref: 'Customer', default: null },
  },
  (s) => {
    s.index({ organizationId: 1, assigneeId: 1, completedAt: 1, dueAt: 1 });
    for (const target of ['leadId', 'dealId', 'customerId']) s.index({ organizationId: 1, [target]: 1 });
    s.index({ remindedAt: 1, completedAt: 1, dueAt: 1 });
  },
);

export const Quotation = tenantModel(
  'Quotation',
  {
    number: { type: String, required: true },
    dealId: { type: ObjectId, ref: 'Deal', required: true },
    revisionOf: { type: ObjectId, ref: 'Quotation', default: null },
    status: { type: String, enum: QUOTATION_STATUSES, default: 'draft' },
    currency: { type: String, required: true },
    ...lineItemFields,
    validUntil: { type: String, required: true },
    notes: { type: String, default: '' },
    // Copied when the quotation is sent. Later edits to either party do not alter it.
    issuer: { type: party, default: null },
    recipient: { type: party, default: null },
    issuedOn: { type: String, default: null },
    decidedAt: { type: Date, default: null },
  },
  (s) => {
    s.index({ organizationId: 1, number: 1 }, { unique: true });
    s.index({ organizationId: 1, dealId: 1 });
    s.index({ organizationId: 1, updatedAt: -1 });
    s.index(
      { organizationId: 1, dealId: 1, status: 1 },
      { unique: true, partialFilterExpression: { status: 'accepted' }, name: 'one_accepted_per_deal' },
    );
  },
);

export const Ticket = tenantModel(
  'Ticket',
  {
    number: { type: String, required: true },
    customerId: { type: ObjectId, ref: 'Customer', required: true },
    subject: { type: String, required: true },
    description: { type: String, default: '' },
    priority: { type: String, enum: TICKET_PRIORITIES, default: 'normal' },
    status: { type: String, enum: TICKET_STATUSES, default: 'open' },
    assigneeId: owner,
    resolution: { type: String, default: '' },
    resolvedAt: { type: Date, default: null },
  },
  (s) => {
    s.index({ organizationId: 1, number: 1 }, { unique: true });
    s.index({ organizationId: 1, status: 1, updatedAt: -1 });
    s.index({ organizationId: 1, assigneeId: 1, status: 1 });
    s.index({ organizationId: 1, customerId: 1 });
  },
);

/** The conversation on a ticket. Entries are never edited, so the record stays reliable. */
export const TicketReply = tenantModel(
  'TicketReply',
  {
    ticketId: { type: ObjectId, ref: 'Ticket', required: true },
    authorId: owner,
    kind: { type: String, enum: REPLY_KINDS, required: true },
    body: { type: String, required: true },
  },
  (s) => s.index({ organizationId: 1, ticketId: 1, createdAt: 1 }),
);
