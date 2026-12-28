import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { renderDocument, sendPdf } from '../../core/document-pdf.js';
import { conflict, notFound } from '../../core/errors.js';
import { checkedTotals, fieldProblem, issuerOf, lineItems, presentItems } from '../../core/line-items.js';
import { sendQuotation } from '../../core/mailer.js';
import { formatCalendarDate, formatMoney, todayIn } from '../../core/money.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Customer, Deal, Lead, Quotation } from '../../models/index.js';
import { OPEN_STAGES, QUOTATION_STATUSES } from '../../models/crm.js';
import { assertCurrent, findDeal, lock, nextNumber, seesAll } from './access.js';

const fields = {
  items: lineItems,
  validUntil: s.calendarDate,
  notes: s.text(3000).default(''),
};

const today = (req) => todayIn(req.auth.organization.settings.timezone);

function totalsFor(req, { items, validUntil }) {
  if (validUntil < today(req)) throw fieldProblem('validUntil', 'Choose today or a later date');
  return checkedTotals(items);
}

const refs = {
  path: 'dealId',
  select: 'title stage customerId leadId',
  populate: [
    { path: 'customerId', select: 'name email' },
    { path: 'leadId', select: 'name company email' },
  ],
};
const summary = (q, req) => ({
  id: q.id,
  version: q.__v ?? 0,
  number: q.number,
  status: q.status,
  expired: q.status === 'sent' && q.validUntil < today(req),
  currency: q.currency,
  total: q.total,
  validUntil: q.validUntil,
  createdAt: q.createdAt,
  deal: q.dealId && { id: q.dealId.id, title: q.dealId.title, stage: q.dealId.stage },
  recipient:
    q.recipient?.name ?? q.dealId?.customerId?.name ?? (q.dealId?.leadId?.company || q.dealId?.leadId?.name) ?? '',
});
const present = (q, req) => ({
  ...summary(q, req),
  items: presentItems(q.items),
  subtotal: q.subtotal,
  tax: q.tax,
  notes: q.notes,
  issuedOn: q.issuedOn,
  recipientEmail: q.recipient?.email ?? q.dealId?.customerId?.email ?? q.dealId?.leadId?.email ?? '',
});
const respond = async (quotation, req) => {
  await quotation.populate(refs);
  return { quotation: present(quotation, req) };
};

/** A quotation is reachable when its deal is. */
async function findQuotation(req, id) {
  const quotation = await Quotation.findById(id);
  const reachable = quotation && (await Deal.exists({ _id: quotation.dealId, ...(!seesAll(req) && { ownerId: req.auth.user._id }) }));
  if (!reachable) throw notFound('Quotation');
  return quotation;
}

async function lockOpenDeal(id) {
  await lock(Deal, id, 'Deal');
  const deal = await Deal.findById(id);
  if (!OPEN_STAGES.includes(deal.stage)) throw conflict('DEAL_CLOSED', 'This deal is closed. Reopen it first.');
  return deal;
}

async function createDraft(req, deal, content) {
  const number = await nextNumber(req, 'quotation', 'Q');
  const [created] = await Quotation.create([{ ...content, number, dealId: deal._id, currency: deal.currency }]);
  await recordAudit('quotation.created', { targetType: 'Quotation', targetId: created._id, metadata: { name: number } });
  return created;
}

/** Who issues and receives the document. Frozen when sent, current details while it is a draft. */
async function partiesOf(quotation, organization) {
  if (quotation.status !== 'draft') {
    const { issuer, recipient, issuedOn } = quotation;
    return { issuer, recipient, issuedOn };
  }
  const deal = await Deal.findById(quotation.dealId);
  const customer = deal.customerId && (await Customer.findById(deal.customerId));
  const lead = !customer && (await Lead.findById(deal.leadId));
  return {
    issuer: issuerOf(organization),
    recipient: customer
      ? { name: customer.name, email: customer.email, phone: customer.phone, address: customer.address }
      : { name: lead.company || lead.name, email: lead.email, phone: lead.phone },
    issuedOn: todayIn(organization.settings.timezone),
  };
}
const pdfOf = async (quotation, organization) => {
  const { issuedOn, ...parties } = await partiesOf(quotation, organization);
  return renderDocument({
    title: 'Quotation',
    document: quotation,
    warning: quotation.status === 'draft' ? 'Draft, not yet issued' : '',
    dates: { Date: issuedOn, 'Valid until': quotation.validUntil },
    recipientLabel: 'Prepared for',
    ...parties,
  });
};

export default function quotationRoutes(limiters) {
  const router = Router();

  router.get(
    '/',
    validate({
      query: s.pageQuery.extend({ dealId: s.objectId.optional(), status: z.enum(QUOTATION_STATUSES).optional() }),
    }),
    async (req, res) => {
      const { page, limit, dealId, status } = req.valid.query;
      const filter = { $and: [status ? { status } : {}] };
      if (dealId) filter.$and.push({ dealId: (await findDeal(req, dealId))._id });
      else if (!seesAll(req)) filter.$and.push({ dealId: { $in: await Deal.distinct('_id', { ownerId: req.auth.user._id }) } });
      const [items, total] = await Promise.all([
        Quotation.find(filter).sort('-createdAt -_id').skip((page - 1) * limit).limit(limit).populate(refs),
        Quotation.countDocuments(filter),
      ]);
      res.json({ page, limit, total, items: items.map((q) => summary(q, req)) });
    },
  );

  router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
    res.json(await respond(await findQuotation(req, req.valid.params.id), req));
  });

  router.get('/:id/pdf', validate({ params: s.idParams }), async (req, res) => {
    const quotation = await findQuotation(req, req.valid.params.id);
    sendPdf(res, quotation.number, await pdfOf(quotation, req.auth.organization));
  });

  router.post('/', can('crm.write'), validate({ body: z.object({ ...fields, dealId: s.objectId }) }), async (req, res) => {
    const { dealId, ...content } = req.valid.body;
    const totals = totalsFor(req, content);
    const quotation = await inTransaction(async () => {
      const deal = await lockOpenDeal((await findDeal(req, dealId))._id);
      return createDraft(req, deal, { ...content, ...totals });
    });
    res.status(201).json(await respond(quotation, req));
  });

  router.put('/:id', can('crm.write'), validate({ params: s.idParams, body: z.object(fields) }), async (req, res) => {
    const totals = totalsFor(req, req.valid.body);
    const quotation = await inTransaction(async () => {
      const found = await findQuotation(req, req.valid.params.id);
      if (found.status !== 'draft') throw conflict('QUOTATION_LOCKED', 'A sent quotation cannot change. Create a revision instead.');
      assertCurrent(req, found);
      found.set({ ...req.valid.body, ...totals });
      await found.save();
      await recordAudit('quotation.updated', { targetType: 'Quotation', targetId: found._id, metadata: { name: found.number } });
      return found;
    });
    res.json(await respond(quotation, req));
  });

  router.delete('/:id', can('crm.write'), validate({ params: s.idParams }), async (req, res) => {
    await inTransaction(async () => {
      const found = await findQuotation(req, req.valid.params.id);
      const { deletedCount } = await Quotation.deleteOne({ _id: found._id, status: 'draft' });
      if (!deletedCount) throw conflict('QUOTATION_LOCKED', 'Only drafts can be deleted.');
      await recordAudit('quotation.deleted', { targetType: 'Quotation', targetId: found._id, metadata: { name: found.number } });
    });
    res.status(204).end();
  });

  /** Issues a draft, and emails the PDF when an address is given. A sent quotation can be emailed again. */
  router.post(
    '/:id/send',
    can('crm.write'),
    limiters.email,
    validate({ params: s.idParams, body: z.object({ email: s.email.nullable().default(null) }) }),
    async (req, res) => {
      const { organization, user } = req.auth;
      const { email } = req.valid.body;
      const quotation = await inTransaction(async () => {
        const found = await findQuotation(req, req.valid.params.id);
        if (found.status === 'accepted' || found.status === 'rejected') {
          throw conflict('QUOTATION_DECIDED', 'This quotation already has a decision.');
        }
        await lockOpenDeal(found.dealId);
        if (found.validUntil < today(req)) {
          throw conflict('QUOTATION_EXPIRED', 'This quotation has expired. Choose a later date, or create a revision.');
        }
        if (found.status === 'draft') {
          found.set({ ...(await partiesOf(found, organization)), status: 'sent' });
          await found.save();
        }
        await recordAudit('quotation.sent', {
          targetType: 'Quotation',
          targetId: found._id,
          metadata: { name: found.number, ...(email && { sentTo: email }) },
        });
        return found;
      });
      const emailed =
        email &&
        (await sendQuotation({
          to: email,
          replyTo: organization.contact?.email || user.email,
          organizationName: quotation.issuer.name,
          number: quotation.number,
          total: formatMoney(quotation.total, quotation.currency),
          validUntil: formatCalendarDate(quotation.validUntil),
          pdf: await pdfOf(quotation, organization),
        }));
      res.json({ ...(await respond(quotation, req)), emailed });
    },
  );

  router.post(
    '/:id/decision',
    can('crm.write'),
    validate({ params: s.idParams, body: z.object({ status: z.enum(['accepted', 'rejected']) }) }),
    async (req, res) => {
      const { status } = req.valid.body;
      const quotation = await inTransaction(async () => {
        const { _id, dealId } = await findQuotation(req, req.valid.params.id);
        const deal = await lockOpenDeal(dealId);
        const found = await Quotation.findById(_id);
        if (found.status !== 'sent') throw conflict('NOT_SENT', 'Only a sent quotation can be accepted or rejected.');
        if (status === 'accepted') {
          if (await Quotation.exists({ dealId, status: 'accepted' })) {
            throw conflict('ALREADY_ACCEPTED', 'Another quotation for this deal was already accepted.');
          }
          deal.amount = found.total;
          await deal.save();
        }
        found.set({ status, decidedAt: new Date() });
        await found.save();
        await recordAudit(`quotation.${status}`, { targetType: 'Quotation', targetId: found._id, metadata: { name: found.number } });
        return found;
      });
      res.json(await respond(quotation, req));
    },
  );

  /** Copies a sent or rejected quotation into a new draft. */
  router.post('/:id/revise', can('crm.write'), validate({ params: s.idParams }), async (req, res) => {
    const quotation = await inTransaction(async () => {
      const found = await findQuotation(req, req.valid.params.id);
      if (found.status === 'draft') throw conflict('STILL_DRAFT', 'This quotation is still a draft. Edit it directly.');
      const deal = await lockOpenDeal(found.dealId);
      const { items, subtotal, tax, total, validUntil, notes } = found.toObject();
      const now = today(req);
      return createDraft(req, deal, {
        items, subtotal, tax, total, notes, revisionOf: found._id, validUntil: validUntil < now ? now : validUntil,
      });
    });
    res.status(201).json(await respond(quotation, req));
  });

  return router;
}
