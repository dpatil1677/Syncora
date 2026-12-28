import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { notify } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { REQUEST_STATUSES } from '../../models/hr.js';
import { decidersToNotify, lockForReview, lockSelf, mayDecide, myEmployee, presentRequest, presentRequests, requestRefs, reviewScope } from './access.js';

export const reason = s.text(300).min(1, 'Give a reason');

const listQuery = s.pageQuery.extend({
  scope: z.enum(['mine', 'review']).default('mine'),
  status: z.enum(REQUEST_STATUSES).optional(),
  employeeId: s.objectId.optional(),
});
const decisionBody = z.discriminatedUnion('status', [
  z.object({ status: z.literal('approved') }),
  z.object({ status: z.literal('rejected'), note: reason }),
  // Withdraws an approval.
  z.object({ status: z.literal('cancelled'), note: reason }),
]);

/**
 * Listing, submitting, cancelling and deciding, shared by leave and attendance corrections.
 *
 * kind.build(req, me)               checks a new request and returns its fields
 * kind.apply(req, request, employee) runs on approval, in the same transaction
 * kind.changed(req, request, employee) runs after an approval is given or taken back (optional)
 * kind.allowWithdrawal               whether an approval can be withdrawn
 * kind.canCancel(req, request)       whether the employee can still cancel it
 */
export function addRequestRoutes(router, kind) {
  const { Model, label, key, link, present } = kind;
  const audit = (event, request, employee) =>
    recordAudit(`${key}.${event}`, { targetType: Model.modelName, targetId: request._id, metadata: { name: employee.name, ...kind.describe(request) } });
  const respond = async (req, request) => {
    const presented = await presentRequest(req, request, present);
    return { request: { ...presented, canCancel: presented.isMine && kind.canCancel(req, request) } };
  };

  router.get('/', can('hr.self', 'hr.manage'), validate({ query: listQuery }), async (req, res) => {
    const { page, limit, scope, status, employeeId } = req.valid.query;
    const mine = scope === 'mine' && (await myEmployee(req));
    const reach = scope === 'mine' ? mine && { employeeId: mine._id } : await reviewScope(req);
    if (!reach) return res.json({ page, limit, total: 0, items: [] });
    const filter = { $and: [reach, status ? { status } : {}, employeeId ? { employeeId } : {}] };
    const [rows, total] = await Promise.all([
      Model.find(filter).sort(kind.sort).skip((page - 1) * limit).limit(limit).populate(requestRefs),
      Model.countDocuments(filter),
    ]);
    const items = await presentRequests(req, rows, present);
    return res.json({ page, limit, total, items: items.map((item, i) => ({ ...item, canCancel: item.isMine && kind.canCancel(req, rows[i]) })) });
  });

  router.post('/', can('hr.self'), validate({ body: kind.body }), async (req, res) => {
    const request = await inTransaction(async () => {
      const me = await lockSelf(req);
      const [created] = await Model.create([{ ...(await kind.build(req, me)), employeeId: me._id, reason: req.valid.body.reason }]);
      await audit('requested', created, me);
      await notify(req, await decidersToNotify(me), `${key}.requested`, `${me.name} ${kind.asks(created)}.`, link);
      return created;
    });
    res.status(201).json(await respond(req, request));
  });

  /** The employee takes back their own request. */
  router.post('/:id/cancel', can('hr.self'), validate({ params: s.idParams }), async (req, res) => {
    const request = await inTransaction(async () => {
      const me = await lockSelf(req);
      const found = await Model.findOne({ _id: req.valid.params.id, employeeId: me._id });
      if (!found) throw notFound(label);
      if (!kind.canCancel(req, found)) throw conflict('CANNOT_CANCEL', 'This request can no longer be cancelled. Ask your manager or HR.');
      const wasApproved = found.status === 'approved';
      found.status = 'cancelled';
      await found.save();
      await audit('cancelled', found, me);
      if (wasApproved) await kind.changed?.(req, found, me);
      if (wasApproved) await notify(req, await decidersToNotify(me), `${key}.cancelled`, `${me.name} cancelled: ${kind.summary(found)}.`, link);
      return found;
    });
    res.json(await respond(req, request));
  });

  router.patch('/:id/decision', can('hr.self', 'hr.manage'), validate({ params: s.idParams, body: decisionBody }), async (req, res) => {
    const { status, note = '' } = req.valid.body;
    const request = await inTransaction(async () => {
      const { request: found, employee } = await lockForReview(Model, req, req.valid.params.id, label);
      if (!(await mayDecide(req, employee))) throw conflict('OWN_REQUEST', 'Someone else has to decide your own request.');
      if (found.status === status) return found;
      const withdrawing = status === 'cancelled';
      if (withdrawing ? found.status !== 'approved' || !kind.allowWithdrawal : found.status !== 'pending') {
        throw conflict('ALREADY_DECIDED', 'This request was already decided. Reload the page to see its status.');
      }
      if (status === 'approved') await kind.apply(req, found, employee);
      found.set({ status, note, decidedById: req.auth.user._id });
      await found.save();
      if (withdrawing || status === 'approved') await kind.changed?.(req, found, employee);
      const outcome = withdrawing ? 'withdrawn' : status;
      await audit(outcome, found, employee);
      if (employee.userId) await notify(req, [employee.userId], `${key}.decision`, `Your request was ${outcome}: ${kind.summary(found)}.`, link);
      return found;
    });
    res.json(await respond(req, request));
  });
}
