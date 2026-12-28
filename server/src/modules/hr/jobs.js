import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { lock, person, searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Candidate, Job } from '../../models/index.js';
import { EMPLOYMENT_TYPES } from '../../models/hr.js';
import { ENDED_STAGES, JOB_STATUSES } from '../../models/recruitment.js';
import { checkDepartment } from './recruitment.js';

const body = z.object({
  title: s.text(100).min(2, 'Enter a job title'),
  departmentId: s.objectId.nullable().default(null),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('full_time'),
  location: s.text(100).default(''),
  description: s.text(5000).default(''),
  openings: z.int('Enter a whole number').min(1, 'Enter at least 1').max(500, 'Enter at most 500'),
  status: z.enum(JOB_STATUSES).default('open'),
});

/** Hired and active candidates of each job. */
async function countsOf(jobs) {
  const rows = await Candidate.aggregate([
    { $match: { jobId: { $in: jobs.map((j) => j._id) } } },
    { $group: { _id: { jobId: '$jobId', stage: '$stage' }, count: { $sum: 1 } } },
  ]);
  return (job) => {
    const own = rows.filter((r) => r._id.jobId.equals(job._id));
    const sum = (test) => own.filter((r) => test(r._id.stage)).reduce((n, r) => n + r.count, 0);
    return { hired: sum((stage) => stage === 'hired'), active: sum((stage) => !ENDED_STAGES.includes(stage)), candidates: sum(() => true) };
  };
}
const present = (j, counts) => ({
  id: j.id,
  title: j.title,
  department: person(j.departmentId),
  employmentType: j.employmentType,
  location: j.location,
  description: j.description,
  openings: j.openings,
  status: j.status,
  ...counts,
});
const respond = async (job) => {
  await job.populate('departmentId', 'name');
  return { job: present(job, (await countsOf([job]))(job)) };
};
const audit = (event, job) => recordAudit(`job.${event}`, { targetType: 'Job', targetId: job._id, metadata: { name: job.title } });

/** People still to be hired across open jobs. */
export async function countVacancies() {
  const jobs = await Job.find({ status: 'open' });
  const counts = await countsOf(jobs);
  return jobs.reduce((sum, j) => sum + Math.max(0, j.openings - counts(j).hired), 0);
}

const router = Router();
router.use(can('hr.recruit'));

router.get('/', validate({ query: s.pageQuery.extend({ q: s.text(100).default(''), status: z.enum(JOB_STATUSES).optional() }) }), async (req, res) => {
  const { page, limit, q, status } = req.valid.query;
  const filter = { $and: [searchFilter(q, ['title', 'location']), status ? { status } : {}] };
  const [items, total] = await Promise.all([
    Job.find(filter).sort('-createdAt -_id').skip((page - 1) * limit).limit(limit).populate('departmentId', 'name'),
    Job.countDocuments(filter),
  ]);
  const counts = await countsOf(items);
  res.json({ page, limit, total, items: items.map((j) => present(j, counts(j))) });
});

router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  const job = await Job.findById(req.valid.params.id);
  if (!job) throw notFound('Job');
  res.json(await respond(job));
});

router.post('/', validate({ body }), async (req, res) => {
  const job = await inTransaction(async () => {
    await checkDepartment(req.valid.body.departmentId);
    const [created] = await Job.create([req.valid.body]);
    await audit('created', created);
    return created;
  });
  res.status(201).json(await respond(job));
});

router.put('/:id', validate({ params: s.idParams, body }), async (req, res) => {
  const job = await inTransaction(async () => {
    await lock(Job, req.valid.params.id, 'Job');
    await checkDepartment(req.valid.body.departmentId);
    const found = await Job.findById(req.valid.params.id);
    found.set(req.valid.body);
    await found.save();
    await audit('updated', found);
    return found;
  });
  res.json(await respond(job));
});

router.delete('/:id', validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    await lock(Job, req.valid.params.id, 'Job');
    const found = await Job.findById(req.valid.params.id);
    if (await Candidate.exists({ jobId: found._id })) throw conflict('JOB_HAS_CANDIDATES', 'This job has candidates. Close it instead.');
    await Job.deleteOne({ _id: found._id });
    await audit('deleted', found);
  });
  res.status(204).end();
});

export default router;
