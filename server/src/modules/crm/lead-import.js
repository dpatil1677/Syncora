import { json, Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { badRequest } from '../../core/errors.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Lead } from '../../models/index.js';
import { ownFilter, resolveOwner } from './access.js';
import { leadFields } from './leads.js';

const MAX_ROWS = 1000;
const row = z.object(leadFields).omit({ ownerId: true });
const body = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1, 'The file has no rows').max(MAX_ROWS, `Import at most ${MAX_ROWS} rows at a time`),
  ownerId: s.objectId.optional(),
  // Reports what would happen without saving anything.
  dryRun: z.boolean().default(true),
});

const digits = (phone) => phone.replace(/\D/g, '').slice(-10);
/** What makes two leads the same: the email, else the phone number, else the name and company. */
const keysOf = (l) => {
  const keys = [l.email && `e:${l.email.toLowerCase()}`, digits(l.phone ?? '').length >= 7 && `p:${digits(l.phone)}`].filter(Boolean);
  return keys.length ? keys : [`n:${l.name.toLowerCase()}|${(l.company ?? '').toLowerCase()}`];
};

const router = Router();

/** Adds many leads at once. Invalid rows and duplicates are left out and reported by their position. */
router.post('/', can('crm.write'), validate({ body }), async (req, res) => {
  const { rows, dryRun } = req.valid.body;
  const ownerId = await resolveOwner(req, req.valid.body.ownerId);
  const { currency } = req.auth.organization.settings;

  const result = await inTransaction(async () => {
    // Only leads the caller can open: a duplicate must not reveal someone else's.
    const seen = new Set((await Lead.find(ownFilter(req)).select('name company email phone').lean()).flatMap(keysOf));
    const errors = [];
    const duplicates = [];
    const ready = [];
    rows.forEach((raw, index) => {
      const parsed = row.safeParse(raw);
      if (!parsed.success) {
        errors.push({ row: index + 1, problems: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) });
        return;
      }
      const keys = keysOf(parsed.data);
      if (keys.some((k) => seen.has(k))) duplicates.push({ row: index + 1, name: parsed.data.name });
      else ready.push({ ...parsed.data, ownerId, currency });
      keys.forEach((k) => seen.add(k));
    });
    if (!dryRun) {
      if (!ready.length) throw badRequest('NOTHING_TO_IMPORT', 'No row can be imported. Fix the problems in the file first.');
      await Lead.insertMany(ready);
      await recordAudit('lead.imported', { metadata: { name: `${ready.length} ${ready.length === 1 ? 'lead' : 'leads'}` } });
    }
    return { ready: ready.length, duplicates, errors, imported: dryRun ? 0 : ready.length };
  });
  res.status(dryRun ? 200 : 201).json(result);
});

/** Files are larger than other requests. */
export const importBody = json({ limit: '2mb' });
export default router;
