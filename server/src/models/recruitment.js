import mongoose from 'mongoose';
import { money, party, userRef } from './fields.js';
import { EMPLOYMENT_TYPES } from './hr.js';
import { tenantModel } from './tenant-model.js';

const { ObjectId } = mongoose.Schema.Types;
const optionalRef = (ref) => ({ type: ObjectId, ref, default: null });

export const JOB_STATUSES = ['open', 'on_hold', 'closed'];
/** Stages HR moves a candidate through. 'hired' follows only from creating the employee. */
export const CANDIDATE_STAGES = ['applied', 'screening', 'interview', 'selected', 'hired', 'rejected', 'withdrawn'];
export const ENDED_STAGES = ['hired', 'rejected', 'withdrawn'];
export const INTERVIEW_STATUSES = ['scheduled', 'completed', 'no_show', 'cancelled'];
export const RECOMMENDATIONS = ['yes', 'unsure', 'no'];
export const OFFER_STATUSES = ['draft', 'sent', 'accepted', 'declined', 'withdrawn'];
/** A candidate has at most one of these. */
export const LIVE_OFFERS = ['draft', 'sent', 'accepted'];

export const Job = tenantModel(
  'Job',
  {
    title: { type: String, required: true },
    departmentId: optionalRef('Department'),
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'full_time' },
    location: { type: String, default: '' },
    description: { type: String, default: '' },
    // How many people to hire in total.
    openings: { type: Number, required: true, min: 1 },
    status: { type: String, enum: JOB_STATUSES, default: 'open' },
  },
  (s) => s.index({ organizationId: 1, status: 1, createdAt: -1 }),
);

/** One person's application for one job. */
export const Candidate = tenantModel(
  'Candidate',
  {
    jobId: { type: ObjectId, ref: 'Job', required: true },
    name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, default: '' },
    source: { type: String, default: '' },
    resumeUrl: { type: String, default: '' },
    notes: { type: String, default: '' },
    stage: { type: String, enum: CANDIDATE_STAGES, default: 'applied' },
    // Why they were rejected or withdrew.
    stageNote: { type: String, default: '' },
    employeeId: optionalRef('Employee'),
  },
  (s) => {
    s.index({ organizationId: 1, jobId: 1, email: 1 }, { unique: true });
    s.index({ organizationId: 1, stage: 1, updatedAt: -1 });
  },
);

export const Interview = tenantModel(
  'Interview',
  {
    candidateId: { type: ObjectId, ref: 'Candidate', required: true },
    at: { type: Date, required: true },
    // A room, or a link to a video call.
    place: { type: String, default: '' },
    interviewerId: userRef,
    scheduledById: userRef,
    status: { type: String, enum: INTERVIEW_STATUSES, default: 'scheduled' },
    recommendation: { type: String, enum: [...RECOMMENDATIONS, null], default: null },
    feedback: { type: String, default: '' },
  },
  (s) => {
    s.index({ organizationId: 1, candidateId: 1, at: -1 });
    s.index({ organizationId: 1, interviewerId: 1, status: 1, at: 1 });
  },
);

/** An offer letter. Its contents cannot change once it was sent. */
export const Offer = tenantModel(
  'Offer',
  {
    candidateId: { type: ObjectId, ref: 'Candidate', required: true },
    number: { type: String, required: true },
    status: { type: String, enum: OFFER_STATUSES, default: 'draft' },
    designation: { type: String, required: true },
    departmentId: optionalRef('Department'),
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, required: true },
    joinsOn: { type: String, required: true },
    replyBy: { type: String, required: true },
    currency: { type: String, required: true },
    // Monthly pay before deductions.
    earnings: [{ _id: false, name: { type: String, required: true }, amount: { ...money, required: true } }],
    terms: { type: String, default: '' },
    // Fixed when it is sent.
    issuedOn: { type: String, default: null },
    issuer: party,
    recipient: party,
    department: { type: String, default: '' },
    // Why it was declined or withdrawn.
    note: { type: String, default: '' },
  },
  (s) => {
    s.index({ organizationId: 1, number: 1 }, { unique: true });
    s.index({ organizationId: 1, candidateId: 1, createdAt: -1 });
  },
);
