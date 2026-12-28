import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { decimal, exportable, sendCsv } from '../../core/csv.js';
import { inTransaction } from '../../core/db.js';
import { conflict } from '../../core/errors.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Activity, Deal, Lead } from '../../models/index.js';
import { LEAD_STATUSES } from '../../models/crm.js';
import { assertCurrent, findLead, lock, notifyAssigned, ownFilter, person, resolveOwner, searchFilter } from './access.js';
import { dealFields, PROBABILITY } from './deals.js';

export const leadFields = {
  name: s.personName,
  company: s.text(120).default(''),
  email: s.optional(s.email).default(''),
  phone: s.optional(s.phone).default(''),
  source: s.text(60).default(''),
  requirements: s.text(3000).default(''),
  budget: s.money.nullable().default(null),
  // 'converted' is set only by converting the lead.
  status: z.enum(LEAD_STATUSES.filter((x) => x !== 'converted')).default('new'),
  ownerId: s.objectId.optional(),
};
const body = z.object(leadFields);
const listQuery = s.pageQuery.extend({
  ...exportable,
  q: s.text(100).default(''),
  status: z.enum(LEAD_STATUSES).optional(),
  ownerId: s.objectId.optional(),
});

const present = (l, dealId) => ({
  id: l.id,
  version: l.__v ?? 0,
  name: l.name,
  company: l.company,
  email: l.email,
  phone: l.phone,
  source: l.source,
  requirements: l.requirements,
  budget: l.budget,
  currency: l.currency,
  status: l.status,
  owner: person(l.ownerId),
  createdAt: l.createdAt,
  ...(dealId !== undefined && { dealId }),
});
const CSV_COLUMNS = {
  Name: (l) => l.name, Company: (l) => l.company, Email: (l) => l.email, Phone: (l) => l.phone, Source: (l) => l.source, Status: (l) => l.status,
  Budget: (l) => decimal(l.budget, l.currency), Currency: (l) => l.currency, Requirements: (l) => l.requirements, Owner: (l) => l.ownerId?.name, Added: (l) => l.createdAt,
};
const respond = async (lead) => {
  await lead.populate('ownerId', 'name');
  const deal = await Deal.exists({ leadId: lead._id });
  return { lead: present(lead, deal?._id ?? null) };
};

const router = Router();

router.get('/', validate({ query: listQuery }), async (req, res) => {
  const { page, limit, q, status, ownerId, format } = req.valid.query;
  const filter = {
    $and: [ownFilter(req), searchFilter(q, ['name', 'company', 'email', 'phone'])],
    ...(status && { status }),
    ...(ownerId && { ownerId }),
  };
  if (format === 'csv') return sendCsv(req, res, 'leads', Lead.find(filter).sort('-updatedAt -_id').populate('ownerId', 'name'), CSV_COLUMNS);
  const [items, total] = await Promise.all([
    Lead.find(filter).sort('-updatedAt -_id').skip((page - 1) * limit).limit(limit).populate('ownerId', 'name'),
    Lead.countDocuments(filter),
  ]);
  return res.json({ page, limit, total, items: items.map((l) => present(l)) });
});

router.get('/:id', validate({ params: s.idParams }), async (req, res) => {
  res.json(await respond(await findLead(req, req.valid.params.id)));
});

router.post('/', can('crm.write'), validate({ body }), async (req, res) => {
  const ownerId = await resolveOwner(req, req.valid.body.ownerId);
  const { currency } = req.auth.organization.settings;
  const lead = await inTransaction(async () => {
    const [created] = await Lead.create([{ ...req.valid.body, ownerId, currency }]);
    await recordAudit('lead.created', { targetType: 'Lead', targetId: created._id, metadata: { name: created.name } });
    await notifyAssigned(req, ownerId, `You were assigned the lead ${created.name}.`, `/app/crm/leads/${created.id}`);
    return created;
  });
  res.status(201).json(await respond(lead));
});

router.put('/:id', can('crm.write'), validate({ params: s.idParams, body }), async (req, res) => {
  const lead = await inTransaction(async () => {
    const found = await findLead(req, req.valid.params.id);
    if (found.status === 'converted') {
      throw conflict('LEAD_CONVERTED', 'This lead became a deal. Continue in the deal instead.');
    }
    const previous = found.ownerId;
    const ownerId = await resolveOwner(req, req.valid.body.ownerId, previous);
    assertCurrent(req, found);
    found.set({ ...req.valid.body, ownerId });
    await found.save();
    if (!previous.equals(ownerId)) {
      await Activity.updateMany({ leadId: found._id, assigneeId: previous, completedAt: null }, { assigneeId: ownerId });
      await notifyAssigned(req, ownerId, `You were assigned the lead ${found.name}.`, `/app/crm/leads/${found.id}`);
    }
    await recordAudit('lead.updated', { targetType: 'Lead', targetId: found._id, metadata: { name: found.name } });
    return found;
  });
  res.json(await respond(lead));
});

router.delete('/:id', can('crm.write'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const lead = await findLead(req, req.valid.params.id);
    if (lead.status === 'converted') throw conflict('LEAD_CONVERTED', 'This lead became a deal and is part of its history.');
    await Lead.deleteOne({ _id: lead._id });
    await Activity.deleteMany({ leadId: lead._id });
    await recordAudit('lead.deleted', { targetType: 'Lead', targetId: lead._id, metadata: { name: lead.name } });
  });
  res.status(204).end();
});

router.post(
  '/:id/convert',
  can('crm.write'),
  validate({ params: s.idParams, body: z.object(dealFields) }),
  async (req, res) => {
    const id = await inTransaction(async () => {
      await lock(Lead, req.valid.params.id, 'Lead');
      const lead = await findLead(req, req.valid.params.id);
      if (lead.status === 'converted') throw conflict('LEAD_CONVERTED', 'This lead was already converted to a deal.');
      const [deal] = await Deal.create([
        {
          ...req.valid.body,
          leadId: lead._id,
          ownerId: lead.ownerId,
          currency: lead.currency,
          probability: PROBABILITY.qualification,
        },
      ]);
      lead.status = 'converted';
      await lead.save();
      await recordAudit('lead.converted', { targetType: 'Lead', targetId: lead._id, metadata: { name: lead.name } });
      return deal.id;
    });
    res.status(201).json({ dealId: id });
  },
);

export default router;
