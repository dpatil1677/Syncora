import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { membersWith, notify } from '../../core/records.js';
import { Customer, Deal, Lead } from '../../models/index.js';

export { assertCurrent, lock, nextNumber, person, searchFilter } from '../../core/records.js';

/*
 * CRM records belong to a sales person. crm.read and crm.write cover a user's own
 * records, and crm.all extends both to every record in the organization.
 * Records outside a user's reach are reported as not found.
 */
export const seesAll = (req) => req.auth.permissions.includes('crm.all');
export const ownFilter = (req) => (seesAll(req) ? {} : { ownerId: req.auth.user._id });

/** Customers are also open to whoever owns one of their deals. */
export async function customerFilter(req) {
  if (seesAll(req)) return {};
  const viaDeals = await Deal.distinct('customerId', { ownerId: req.auth.user._id, customerId: { $ne: null } });
  return { $or: [{ ownerId: req.auth.user._id }, { _id: { $in: viaDeals } }] };
}

const find = async (Model, id, filter, label) => {
  const record = await Model.findOne({ $and: [{ _id: id }, filter] });
  if (!record) throw notFound(label);
  return record;
};
export const findLead = (req, id) => find(Lead, id, ownFilter(req), 'Lead');
export const findDeal = (req, id) => find(Deal, id, ownFilter(req), 'Deal');
export const findCustomer = async (req, id) => find(Customer, id, await customerFilter(req), 'Customer');

/** Members who can work with CRM records, for owner and assignee choices. */
export const salesPeople = (filter) => membersWith('crm.write', filter);

/** Resolves who a record is assigned to. Only crm.all may choose someone else. */
export async function resolveOwner(req, requested, current) {
  const fallback = current ?? req.auth.user._id;
  if (!requested || fallback.equals(requested)) return fallback;
  if (!seesAll(req)) throw forbidden('CANNOT_REASSIGN', 'Ask a sales manager to assign records to someone else.');
  const [member] = await salesPeople({ userId: requested });
  if (!member) throw badRequest('INVALID_OWNER', 'Choose an active member with CRM access.');
  return member.userId._id;
}

export const notifyAssigned = (req, userId, message, link) => notify(req, [userId], 'crm.assigned', message, link);
