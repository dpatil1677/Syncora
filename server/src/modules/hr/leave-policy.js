import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { can, validate } from '../../middleware/index.js';
import { LeavePolicy } from '../../models/index.js';
import { LIMITED_LEAVE } from '../../models/hr.js';

const days = z.number('Enter a number of days').min(0, 'Enter 0 or more').max(366, 'Enter at most 366').multipleOf(0.5, 'Use whole or half days').nullable();
const body = z.object(Object.fromEntries(LIMITED_LEAVE.map((type) => [type, days])));
const present = (policy) => ({ allowances: Object.fromEntries(LIMITED_LEAVE.map((type) => [type, policy?.[type] ?? null])) });

const router = Router();
router.use(can('hr.manage'));

router.get('/', async (_req, res) => {
  res.json(present(await LeavePolicy.findOne()));
});

/** Applies to every year. Leave that is already approved stays, even above a lowered allowance. */
router.put('/', validate({ body }), async (req, res) => {
  const policy = await inTransaction(async () => {
    const saved = await LeavePolicy.findOneAndUpdate({}, req.valid.body, { upsert: true, returnDocument: 'after' });
    await recordAudit('leave_policy.updated', { targetType: 'LeavePolicy', targetId: saved._id, metadata: { name: LIMITED_LEAVE.map((t) => `${t} ${saved[t] ?? 'no limit'}`).join(', ') } });
    return saved;
  });
  res.json(present(policy));
});

export default router;
