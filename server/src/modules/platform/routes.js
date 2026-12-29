import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { runInTenant, runUnscoped } from '../../core/context.js';
import { inTransaction } from '../../core/db.js';
import { notFound } from '../../core/errors.js';
import { idParams, pageQuery } from '../../core/schemas.js';
import { authenticate, requireSuperAdmin, validate } from '../../middleware/index.js';
import { Enquiry, Membership, Organization } from '../../models/index.js';

/** Platform administration: organization status and requests from the public site, never a tenant's own records. */
const router = Router();
router.use(authenticate, requireSuperAdmin);

const present = (o, memberCount) => ({
  id: o.id,
  name: o.name,
  slug: o.slug,
  status: o.status,
  createdAt: o.createdAt,
  memberCount,
});

router.get('/organizations', validate({ query: pageQuery }), async (req, res) => {
  const { page, limit } = req.valid.query;
  const [organizations, total] = await Promise.all([
    Organization.find()
      .sort('-createdAt -_id')
      .skip((page - 1) * limit)
      .limit(limit),
    Organization.countDocuments(),
  ]);
  const counts = await runUnscoped(() =>
    Membership.aggregate([
      { $match: { organizationId: { $in: organizations.map((o) => o._id) }, status: 'active' } },
      { $group: { _id: '$organizationId', count: { $sum: 1 } } },
    ]),
  );
  const countOf = new Map(counts.map((c) => [String(c._id), c.count]));
  res.json({ page, limit, total, items: organizations.map((o) => present(o, countOf.get(o.id) ?? 0)) });
});

router.patch(
  '/organizations/:id/status',
  validate({ params: idParams, body: z.object({ status: z.enum(['active', 'suspended']) }) }),
  async (req, res) => {
    const { status } = req.valid.body;
    const organization = await inTransaction(async () => {
      // Pending organizations become active only when their owner verifies the email address.
      const updated = await Organization.findOneAndUpdate(
        { _id: req.valid.params.id, status: { $ne: 'pending' } },
        { status },
        { returnDocument: 'after' },
      );
      if (!updated) throw notFound('Organization');
      await runInTenant(updated._id, () =>
        recordAudit(status === 'suspended' ? 'organization.suspended' : 'organization.reactivated', {
          targetType: 'Organization',
          targetId: updated._id,
        }),
      );
      return updated;
    });
    res.json({ id: organization.id, status: organization.status });
  },
);

/* ---------- Demo requests and messages from the public site ---------- */

const enquiryStatus = z.enum(['new', 'contacted', 'closed']);
const presentEnquiry = ({ _id, __v, ...e }) => ({ id: String(_id), ...e });

router.get('/enquiries', validate({ query: pageQuery.extend({ status: enquiryStatus.optional() }) }), async (req, res) => {
  const { page, limit, status } = req.valid.query;
  const filter = status ? { status } : {};
  const [items, total] = await Promise.all([
    Enquiry.find(filter).sort('-createdAt -_id').skip((page - 1) * limit).limit(limit).lean(),
    Enquiry.countDocuments(filter),
  ]);
  res.json({ page, limit, total, items: items.map(presentEnquiry) });
});

router.patch('/enquiries/:id', validate({ params: idParams, body: z.object({ status: enquiryStatus }) }), async (req, res) => {
  const enquiry = await Enquiry.findByIdAndUpdate(req.valid.params.id, { status: req.valid.body.status }, { returnDocument: 'after' }).lean();
  if (!enquiry) throw notFound('Request');
  res.json(presentEnquiry(enquiry));
});

/** For spam, and for people who ask to have their details removed. */
router.delete('/enquiries/:id', validate({ params: idParams }), async (req, res) => {
  if (!(await Enquiry.findByIdAndDelete(req.valid.params.id))) throw notFound('Request');
  res.status(204).end();
});

export default router;
