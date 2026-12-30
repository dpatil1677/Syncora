import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { notify } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Interview } from '../../models/index.js';
import { RECOMMENDATIONS } from '../../models/recruitment.js';
import { audit, candidateLink, lockCandidate, presentInterview, recruits } from './recruitment.js';

const outcome = z.discriminatedUnion('status', [
  z.object({ status: z.literal('completed'), recommendation: z.enum(RECOMMENDATIONS, 'Choose a recommendation'), feedback: s.text(3000).min(1, 'Write a few words of feedback') }),
  z.object({ status: z.literal('no_show') }),
  z.object({ status: z.literal('cancelled') }),
]);

/** What an interviewer needs for each interview, not the whole application. Soonest first. */
export async function interviewsFor(filter, limit) {
  const items = await Interview.find(filter)
    .sort('at _id')
    .limit(limit)
    .populate({ path: 'candidateId', select: 'name resumeUrl jobId', populate: { path: 'jobId', select: 'title' } });
  return items.map((i) => ({
    ...presentInterview(i),
    candidate: { name: i.candidateId.name, resumeUrl: i.candidateId.resumeUrl },
    job: i.candidateId.jobId.title,
  }));
}

const router = Router();

/** Interviews the caller still has to hold or report on. */
router.get('/', can('hr.self', 'hr.recruit'), async (req, res) => {
  res.json({ items: await interviewsFor({ interviewerId: req.auth.user._id, status: 'scheduled' }, 50) });
});

/** The interviewer or a recruiter records what happened. Only a recruiter calls one off. */
router.patch('/:id', can('hr.self', 'hr.recruit'), validate({ params: s.idParams, body: outcome }), async (req, res) => {
  const interview = await inTransaction(async () => {
    const reach = recruits(req) ? {} : { interviewerId: req.auth.user._id };
    const reachable = await Interview.findOne({ $and: [{ _id: req.valid.params.id }, reach] });
    if (!reachable) throw notFound('Interview');
    const candidate = await lockCandidate(reachable.candidateId);
    const found = await Interview.findById(reachable._id);
    if (found.status !== 'scheduled') throw conflict('INTERVIEW_CLOSED', 'This interview already has a result.');
    const { status } = req.valid.body;
    if (status === 'cancelled' && !recruits(req)) throw conflict('ASK_RECRUITER', 'Ask whoever scheduled this interview to cancel it.');
    found.set(req.valid.body);
    await found.save();
    await audit(`interview.${status}`, candidate);
    if (status === 'cancelled') await notify(req, [found.interviewerId], 'interview.cancelled', `The interview with ${candidate.name} was cancelled.`, '/app/hr/me');
    else await notify(req, [found.scheduledById], 'interview.reported', `The interview with ${candidate.name} has a result.`, candidateLink(candidate));
    return found;
  });
  await interview.populate('interviewerId', 'name');
  res.json({ interview: presentInterview(interview) });
});

export default router;
