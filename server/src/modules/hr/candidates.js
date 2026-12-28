import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { fieldProblem } from '../../core/line-items.js';
import { instantAt } from '../../core/money.js';
import { lock, notify, searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Candidate, Interview, Job, Membership, Offer, Salary } from '../../models/index.js';
import { CANDIDATE_STAGES } from '../../models/recruitment.js';
import { managesHr, today } from './access.js';
import { addEmployee } from './employees.js';
import { assertNotHired, audit, cancelInterviews, liveOffer, lockCandidate, presentInterview, presentOffer } from './recruitment.js';

const body = z.object({
  name: s.personName,
  email: s.email,
  phone: s.optional(s.phone).default(''),
  source: s.text(60).default(''),
  resumeUrl: s.optional(s.httpsUrl).default(''),
  notes: s.text(3000).default(''),
});
const stageBody = z.object({ stage: z.enum(CANDIDATE_STAGES.filter((x) => x !== 'hired')), note: s.text(300).default('') });
const interviewBody = z.object({
  date: s.calendarDate,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time'),
  place: s.text(300).default(''),
  interviewerId: s.objectId,
});
const hireBody = z.object({
  email: s.email,
  roleId: s.objectId.optional(),
  managerId: s.objectId.nullable().default(null),
  joinedOn: s.calendarDate,
  setSalary: z.boolean().default(true),
});

const summary = (c) => ({
  id: c.id,
  name: c.name,
  email: c.email,
  source: c.source,
  stage: c.stage,
  job: c.jobId && { id: c.jobId.id, title: c.jobId.title },
  createdAt: c.createdAt,
});
async function detail(req, candidate) {
  await candidate.populate('jobId', 'title departmentId employmentType status');
  const interviews = await Interview.find({ candidateId: candidate._id }).sort('-at').populate('interviewerId', 'name');
  const offers = await Offer.find({ candidateId: candidate._id }).sort('-createdAt -_id').populate('departmentId', 'name');
  const { phone, resumeUrl, notes, stageNote, employeeId, jobId } = candidate;
  return {
    candidate: {
      ...summary(candidate),
      job: jobId && { id: jobId.id, title: jobId.title, departmentId: jobId.departmentId, employmentType: jobId.employmentType },
      phone, resumeUrl, notes, stageNote, employeeId,
      interviews: interviews.map(presentInterview),
      offers: offers.map((o) => presentOffer(o, today(req))),
      canHire: candidate.stage === 'selected' && offers.some((o) => o.status === 'accepted') && managesHr(req),
    },
  };
}

const router = Router();
router.use(can('hr.recruit'));

router.get(
  '/',
  validate({ query: s.pageQuery.extend({ q: s.text(100).default(''), stage: z.enum(CANDIDATE_STAGES).optional(), jobId: s.objectId.optional() }) }),
  async (req, res) => {
    const { page, limit, q, stage, jobId } = req.valid.query;
    const filter = { $and: [searchFilter(q, ['name', 'email']), stage ? { stage } : {}, jobId ? { jobId } : {}] };
    const [items, total] = await Promise.all([
      Candidate.find(filter).sort('-createdAt -_id').skip((page - 1) * limit).limit(limit).populate('jobId', 'title'),
      Candidate.countDocuments(filter),
    ]);
    res.json({ page, limit, total, items: items.map(summary) });
  },
);

router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  const candidate = await Candidate.findById(req.valid.params.id);
  if (!candidate) throw notFound('Candidate');
  res.json(await detail(req, candidate));
});

const assertNew = async (jobId, email, except) => {
  if (await Candidate.exists({ jobId, email, _id: { $ne: except } })) throw fieldProblem('email', 'This person already applied for this job');
};

router.post('/', validate({ body: body.extend({ jobId: s.objectId }) }), async (req, res) => {
  const candidate = await inTransaction(async () => {
    const { jobId, email } = req.valid.body;
    await lock(Job, jobId, 'Job');
    const job = await Job.findById(jobId);
    if (job.status !== 'open') throw conflict('JOB_NOT_OPEN', 'This job is not open for candidates.');
    await assertNew(jobId, email);
    const [created] = await Candidate.create([req.valid.body]);
    await audit('candidate.added', created);
    return created;
  });
  res.status(201).json(await detail(req, candidate));
});

/** Runs a change on a locked candidate and answers with the result. */
const change = (fn, status = 200) => async (req, res) => {
  const candidate = await inTransaction(async () => {
    const found = await lockCandidate(req.valid.params.id);
    assertNotHired(found);
    await fn(req, found);
    return found;
  });
  res.status(status).json(await detail(req, candidate));
};

router.put(
  '/:id',
  validate({ params: s.idParams, body }),
  change(async (req, found) => {
    await assertNew(found.jobId, req.valid.body.email, found._id);
    found.set(req.valid.body);
    await found.save();
    await audit('candidate.updated', found);
  }),
);

router.patch(
  '/:id/stage',
  validate({ params: s.idParams, body: stageBody }),
  change(async (req, found) => {
    const { stage, note } = req.valid.body;
    if (found.stage === stage) return;
    const offer = await liveOffer(found);
    if (offer) throw conflict('OFFER_OPEN', `Offer ${offer.number} is still open. ${offer.status === 'draft' ? 'Delete' : 'Withdraw'} it first.`);
    const ended = stage === 'rejected' || stage === 'withdrawn';
    if (ended) await cancelInterviews(req, found);
    found.set({ stage, stageNote: ended ? note : '' });
    await found.save();
    await audit('candidate.moved', found, { name: `${found.name}: ${stage}` });
  }),
);

/** Removes everything held about someone, for example when they ask for it. */
router.delete('/:id', validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const found = await lockCandidate(req.valid.params.id);
    assertNotHired(found);
    const offer = await liveOffer(found);
    if (offer && offer.status !== 'draft') throw conflict('OFFER_OPEN', `Offer ${offer.number} is still open. Withdraw it first.`);
    await cancelInterviews(req, found);
    await Interview.deleteMany({ candidateId: found._id });
    await Offer.deleteMany({ candidateId: found._id });
    await Candidate.deleteOne({ _id: found._id });
    await audit('candidate.deleted', found);
  });
  res.status(204).end();
});

router.post(
  '/:id/interviews',
  validate({ params: s.idParams, body: interviewBody }),
  change(async (req, found) => {
    const { date, time, place, interviewerId } = req.valid.body;
    if (found.stage === 'rejected' || found.stage === 'withdrawn') throw conflict('CANDIDATE_CLOSED', 'Move this candidate back to an open stage first.');
    if (!(await Membership.exists({ userId: interviewerId, status: 'active' }))) throw fieldProblem('interviewerId', 'Choose an active member');
    const at = instantAt(date, time, req.auth.organization.settings.timezone);
    await Interview.create([{ candidateId: found._id, at, place, interviewerId, scheduledById: req.auth.user._id }]);
    if (found.stage === 'applied' || found.stage === 'screening') {
      found.stage = 'interview';
      await found.save();
    }
    await audit('interview.scheduled', found);
    await notify(req, [interviewerId], 'interview.scheduled', `You are interviewing ${found.name} on ${date} at ${time}.`, '/app/hr/me');
  }, 201),
);

/** Turns a candidate with an accepted offer into an employee, with an invitation and their agreed pay. */
router.post('/:id/hire', can('hr.manage'), validate({ params: s.idParams, body: hireBody }), async (req, res) => {
  const { roleId, setSalary, ...values } = req.valid.body;
  const { candidate, employee, deliver } = await inTransaction(async () => {
    const found = await lockCandidate(req.valid.params.id);
    assertNotHired(found);
    const offer = await liveOffer(found);
    if (offer?.status !== 'accepted') throw conflict('NO_ACCEPTED_OFFER', 'Record an accepted offer before hiring.');
    const { designation, departmentId, employmentType, currency, earnings } = offer;
    const added = await addEmployee(req, { ...values, name: found.name, phone: found.phone, designation, departmentId, employmentType }, roleId);
    if (setSalary && req.auth.permissions.includes('hr.salary')) {
      await Salary.create([{ employeeId: added.employee._id, from: values.joinedOn.slice(0, 7), currency, earnings, deductions: [] }]);
      await audit('salary.set', found);
    }
    await cancelInterviews(req, found);
    found.set({ stage: 'hired', employeeId: added.employee._id });
    await found.save();
    await audit('candidate.hired', found);

    // The job is done once every opening is filled.
    await lock(Job, found.jobId, 'Job');
    const job = await Job.findById(found.jobId);
    if (job.status === 'open' && (await Candidate.countDocuments({ jobId: job._id, stage: 'hired' })) >= job.openings) {
      job.status = 'closed';
      await job.save();
    }
    return { candidate: found, ...added };
  });
  deliver();
  res.status(201).json({ employeeId: employee.id, ...(await detail(req, candidate)) });
});

export default router;
