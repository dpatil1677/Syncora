import { Router } from 'express';
import { person } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Payment } from '../../models/index.js';

export const paymentRefs = { path: 'recordedById', select: 'name' };

export const presentPayment = (p) => ({
  id: p.id,
  amount: p.amount,
  currency: p.currency,
  receivedOn: p.receivedOn,
  method: p.method,
  reference: p.reference,
  recordedBy: person(p.recordedById),
  reversed: Boolean(p.reversedAt),
  reversalReason: p.reversalReason,
});

const router = Router();

/** Every receipt, newest first. Receipts are recorded through their invoice. */
router.get('/', can('erp.billing'), validate({ query: s.pageQuery }), async (req, res) => {
  const { page, limit } = req.valid.query;
  const [items, total] = await Promise.all([
    Payment.find()
      .sort('-receivedOn -_id')
      .skip((page - 1) * limit)
      .limit(limit)
      .populate([paymentRefs, { path: 'invoiceId', select: 'number customerId', populate: { path: 'customerId', select: 'name' } }]),
    Payment.countDocuments(),
  ]);
  res.json({
    page,
    limit,
    total,
    items: items.map((p) => ({
      ...presentPayment(p),
      invoice: p.invoiceId && { id: p.invoiceId.id, number: p.invoiceId.number, customer: p.invoiceId.customerId?.name },
    })),
  });
});

export default router;
