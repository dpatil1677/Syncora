import { badRequest, conflict } from '../../core/errors.js';
import { lock, notify, person } from '../../core/records.js';
import { recordAudit } from '../../core/audit.js';
import { belongsToTenant } from '../../core/tenant-plugin.js';
import { Candidate, Department, Interview, Offer } from '../../models/index.js';
import { LIVE_OFFERS } from '../../models/recruitment.js';
import { presentLines } from './salaries.js';

export const recruits = (req) => req.auth.permissions.includes('hr.recruit');
export const candidateLink = (candidate) => `/app/hr/candidates/${candidate.id}`;

export async function checkDepartment(departmentId) {
  if (departmentId && !(await belongsToTenant(Department, departmentId))) {
    throw badRequest('INVALID_DEPARTMENT', 'Choose a department from this workspace.');
  }
}

/** Stage, interviews, offers and hiring of a candidate change one at a time. */
export async function lockCandidate(id) {
  await lock(Candidate, id, 'Candidate');
  return Candidate.findById(id);
}
export const liveOffer = (candidate) => Offer.findOne({ candidateId: candidate._id, status: { $in: LIVE_OFFERS } });

export const audit = (event, candidate, metadata) =>
  recordAudit(event, { targetType: 'Candidate', targetId: candidate._id, metadata: { name: candidate.name, ...metadata } });

/** Calls off interviews that are still ahead, and tells the interviewers. */
export async function cancelInterviews(req, candidate) {
  const open = await Interview.find({ candidateId: candidate._id, status: 'scheduled' });
  if (!open.length) return;
  await Interview.updateMany({ _id: { $in: open.map((i) => i._id) } }, { status: 'cancelled' });
  await notify(req, open.map((i) => i.interviewerId), 'interview.cancelled', `The interview with ${candidate.name} was cancelled.`, '/app/hr/me');
}

export const presentInterview = (i) => ({
  id: i.id,
  at: i.at,
  place: i.place,
  interviewer: person(i.interviewerId),
  status: i.status,
  recommendation: i.recommendation,
  feedback: i.feedback,
});
export const presentOffer = (o, today) => ({
  id: o.id,
  number: o.number,
  status: o.status,
  expired: o.status === 'sent' && o.replyBy < today,
  designation: o.designation,
  // The name on the letter stays, even if the department is renamed later.
  department: o.departmentId?.name ? { id: o.departmentId.id, name: o.department || o.departmentId.name } : null,
  employmentType: o.employmentType,
  joinsOn: o.joinsOn,
  replyBy: o.replyBy,
  currency: o.currency,
  earnings: presentLines(o.earnings),
  terms: o.terms,
  issuedOn: o.issuedOn,
  note: o.note,
});

/** Contents of an ended application stay as they were. */
export function assertNotHired(candidate) {
  if (candidate.stage === 'hired') throw conflict('ALREADY_HIRED', 'This candidate was hired. Continue on their employee record.');
}
