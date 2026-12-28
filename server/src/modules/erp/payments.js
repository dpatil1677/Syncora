import { Router } from 'express';
import { decimal, exportable, sendCsv } from '../../core/csv.js';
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

const invoiceRef = { path: 'invoiceId', select: 'number customerId', populate: { path: 'customerId', select: 'name' } };

const router = Router();

/** Every receipt, newest first. Receipts are recorded through their invoice. */
router.get('/', can('erp.billing'), validate({ query: s.pageQuery.extend(exportable) }), async (req, res) => {
  const { page, limit, format } = req.valid.query;
  if (format === 'csv') {
    return sendCsv(req, res, 'payments', Payment.find().sort('-receivedOn -_id').populate([paymentRefs, invoiceRef]), {
      Received: (p) => p.receivedOn, Invoice: (p) => p.invoiceId?.number, Customer: (p) => p.invoiceId?.customerId?.name, Amount: (p) => decimal(p.amount, p.currency), Currency: (p) => p.currency, Method: (p) => p.method, Reference: (p) => p.reference,
      'Recorded by': (p) => p.recordedById?.name, Reversed: (p) => (p.reversedAt ? 'yes' : 'no'), 'Reversal reason': (p) => p.reversalReason,
    });
  }
  const [items, total] = await Promise.all([
    Payment.find()
      .sort('-receivedOn -_id')
      .skip((page - 1) * limit)
      .limit(limit)
      .populate([paymentRefs, invoiceRef]),
    Payment.countDocuments(),
  ]);
  return res.json({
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
