import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict } from '../../core/errors.js';
import { email, httpsUrl, optional, organizationName, phone } from '../../core/schemas.js';
import { authenticate, can, requireTenant, validate } from '../../middleware/index.js';
import { createOrganization, presentOrganization } from './service.js';

const isTimezone = (value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const flatten = ({ contact, settings, ...rest }) => ({ ...rest, ...contact, ...settings });

const updateSchema = z.object({
  name: organizationName,
  contact: z.object({
    email: optional(email),
    phone: optional(phone),
    address: z.string().trim().max(300),
    website: optional(httpsUrl),
  }),
  logoUrl: optional(httpsUrl),
  settings: z.object({
    timezone: z.string().refine(isTimezone, 'Choose a valid time zone'),
    currency: z.enum(Intl.supportedValuesOf('currency'), 'Choose a valid currency'),
    workingDays: z
      .array(z.int().min(0).max(6))
      .min(1, 'Choose at least one working day')
      .transform((days) => [...new Set(days)].sort()),
    // Left out by older clients, which keeps the current choice.
    requireTwoStep: z.boolean().optional(),
  }),
});

const router = Router();
router.use(authenticate);

router.post('/', validate({ body: z.object({ name: organizationName }) }), async (req, res) => {
  const organization = await inTransaction(() =>
    createOrganization({ name: req.valid.body.name, userId: req.auth.user._id, status: 'active' }),
  );
  res.status(201).json({ organization: presentOrganization(organization) });
});

router.get('/current', requireTenant, (req, res) => {
  res.json({ organization: presentOrganization(req.auth.organization) });
});

router.put('/current', requireTenant, can('organization.update'), validate({ body: updateSchema }), async (req, res) => {
  const { organization } = req.auth;
  const { settings } = req.valid.body;
  settings.requireTwoStep ??= organization.settings.requireTwoStep;
  if (settings.requireTwoStep && !req.auth.user.twoStep?.enabledAt) {
    throw conflict('TWO_STEP_FIRST', 'Turn on two-step verification for your own account first, so you do not lock yourself out.');
  }
  const before = flatten(presentOrganization(organization));
  await inTransaction(async () => {
    organization.set(req.valid.body);
    const after = flatten(presentOrganization(organization));
    const changed = Object.keys(after).filter((key) => String(after[key]) !== String(before[key]));
    await organization.save();
    await recordAudit('organization.updated', {
      targetType: 'Organization',
      targetId: organization._id,
      metadata: { changed },
    });
  });
  res.json({ organization: presentOrganization(organization) });
});

export default router;
