import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../../core/db.js';
import { sendPdf } from '../../core/document-pdf.js';
import { conflict, notFound } from '../../core/errors.js';
import { fieldProblem, issuerOf } from '../../core/line-items.js';
import { sendOffer } from '../../core/mailer.js';
import { formatCalendarDate } from '../../core/money.js';
import { nextNumber } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Candidate, Offer } from '../../models/index.js';
import { EMPLOYMENT_TYPES } from '../../models/hr.js';
import { today } from './access.js';
import { renderOffer } from './offer-pdf.js';
import { assertNotHired, audit, checkDepartment, liveOffer, lockCandidate, presentOffer } from './recruitment.js';
import { payLines } from './salaries.js';

const fields = {
  designation: s.text(100).min(2, 'Enter a job title'),
  departmentId: s.objectId.nullable().default(null),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  joinsOn: s.calendarDate,
  replyBy: s.calendarDate,
  earnings: payLines.min(1, 'Add at least one line'),
  terms: s.text(5000).default(''),
};
const decisionBody = z.discriminatedUnion('status', [
  z.object({ status: z.literal('accepted') }),
  z.object({ status: z.literal('declined'), note: s.text(300).default('') }),
  z.object({ status: z.literal('withdrawn'), note: s.text(300).min(1, 'Give a reason') }),
]);

async function checkContent(req, { replyBy, joinsOn, departmentId }) {
  if (replyBy < today(req)) throw fieldProblem('replyBy', 'Choose today or a later date');
  if (joinsOn < replyBy) throw fieldProblem('joinsOn', 'Choose a date after the reply date');
  await checkDepartment(departmentId);
}
const respond = async (req, offer) => {
  await offer.populate('departmentId', 'name');
  return { offer: presentOffer(offer, today(req)) };
};

/** What the letter says about both sides: fixed once sent, current while it is a draft. */
async function partiesOf(req, offer) {
  if (offer.status !== 'draft') return offer;
  await offer.populate('departmentId', 'name');
  const { name, email, phone } = await Candidate.findById(offer.candidateId);
  return { issuer: issuerOf(req.auth.organization), recipient: { name, email, phone }, department: offer.departmentId?.name ?? '', issuedOn: today(req) };
}

/** Locks the candidate, then loads the offer as it is now. */
async function lockOffer(id) {
  const reachable = await Offer.findById(id);
  if (!reachable) throw notFound('Offer');
  const candidate = await lockCandidate(reachable.candidateId);
  assertNotHired(candidate);
  return { candidate, offer: await Offer.findById(id) };
}

export default function offerRoutes(limiters) {
  const router = Router();
  router.use(can('hr.recruit'));

  router.post('/', validate({ body: z.object({ ...fields, candidateId: s.objectId }) }), async (req, res) => {
    const offer = await inTransaction(async () => {
      const candidate = await lockCandidate(req.valid.body.candidateId);
      assertNotHired(candidate);
      if (candidate.stage !== 'selected') throw conflict('NOT_SELECTED', 'Move this candidate to Selected before making an offer.');
      if (await liveOffer(candidate)) throw conflict('OFFER_EXISTS', 'This candidate already has an open offer.');
      await checkContent(req, req.valid.body);
      const number = await nextNumber(req, 'offer', 'O');
      const [created] = await Offer.create([{ ...req.valid.body, number, currency: req.auth.organization.settings.currency }]);
      await audit('offer.created', candidate, { name: `${number}, ${candidate.name}` });
      return created;
    });
    res.status(201).json(await respond(req, offer));
  });

  router.put('/:id', validate({ params: s.idParams, body: z.object(fields) }), async (req, res) => {
    const offer = await inTransaction(async () => {
      const { candidate, offer: found } = await lockOffer(req.valid.params.id);
      if (found.status !== 'draft') throw conflict('OFFER_LOCKED', 'A sent offer cannot change. Withdraw it and make a new one.');
      await checkContent(req, req.valid.body);
      found.set(req.valid.body);
      await found.save();
      await audit('offer.updated', candidate, { name: `${found.number}, ${candidate.name}` });
      return found;
    });
    res.json(await respond(req, offer));
  });

  router.delete('/:id', validate({ params: s.idParams }), async (req, res) => {
    await inTransaction(async () => {
      const { candidate, offer: found } = await lockOffer(req.valid.params.id);
      if (found.status !== 'draft') throw conflict('OFFER_LOCKED', 'Only a draft can be deleted.');
      await Offer.deleteOne({ _id: found._id });
      await audit('offer.deleted', candidate, { name: `${found.number}, ${candidate.name}` });
    });
    res.status(204).end();
  });

  router.get('/:id/pdf', validate({ params: s.idParams }), async (req, res) => {
    const offer = await Offer.findById(req.valid.params.id);
    if (!offer) throw notFound('Offer');
    sendPdf(res, `Offer-${offer.number}`, await renderOffer(offer, await partiesOf(req, offer)));
  });

  /** Issues a draft, and emails the letter when an address is given. A sent offer can be emailed again. */
  router.post('/:id/send', limiters.email, validate({ params: s.idParams, body: z.object({ email: s.email.nullable().default(null) }) }), async (req, res) => {
    const { organization, user } = req.auth;
    const { email } = req.valid.body;
    const offer = await inTransaction(async () => {
      const { candidate, offer: found } = await lockOffer(req.valid.params.id);
      if (found.status !== 'draft' && found.status !== 'sent') throw conflict('OFFER_DECIDED', 'This offer already has a decision.');
      if (found.replyBy < today(req)) throw conflict('OFFER_EXPIRED', 'The reply date of this offer has passed.');
      if (found.status === 'draft') {
        const { issuer, recipient, department, issuedOn } = await partiesOf(req, found);
        found.set({ issuer, recipient, department, issuedOn, status: 'sent' });
        await found.save();
      }
      await audit('offer.sent', candidate, { name: `${found.number}, ${candidate.name}`, ...(email && { sentTo: email }) });
      return found;
    });
    const emailed =
      email &&
      (await sendOffer({
        to: email,
        replyTo: organization.contact?.email || user.email,
        organizationName: offer.issuer.name,
        number: offer.number,
        designation: offer.designation,
        replyBy: formatCalendarDate(offer.replyBy),
        pdf: await renderOffer(offer, offer),
      }));
    res.json({ ...(await respond(req, offer)), emailed });
  });

  /** Records the candidate's answer, or takes the offer back. */
  router.post('/:id/decision', validate({ params: s.idParams, body: decisionBody }), async (req, res) => {
    const { status, note = '' } = req.valid.body;
    const offer = await inTransaction(async () => {
      const { candidate, offer: found } = await lockOffer(req.valid.params.id);
      if (found.status === status) return found;
      const allowed = status === 'withdrawn' ? ['sent', 'accepted'] : ['sent'];
      if (!allowed.includes(found.status)) throw conflict('OFFER_NOT_OPEN', 'This offer is not waiting for an answer.');
      found.set({ status, note });
      await found.save();
      await audit(`offer.${status}`, candidate, { name: `${found.number}, ${candidate.name}` });
      return found;
    });
    res.json(await respond(req, offer));
  });

  return router;
}
