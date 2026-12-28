import { Membership, Notification, Organization } from '../models/index.js';
import { notFound } from './errors.js';
import { permissionsOf } from './permissions.js';

/** Confirms a record still exists and makes concurrent transactions on it run one after the other. */
export async function lock(Model, id, label) {
  const { matchedCount } = await Model.updateOne({ _id: id }, { $set: { updatedAt: new Date() } });
  if (!matchedCount) throw notFound(label);
}

export const person = (user) => (user?.name ? { id: user.id, name: user.name } : null);

export const searchFilter = (q, fields) => {
  if (!q) return {};
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  return { $or: fields.map((f) => ({ [f]: pattern })) };
};

/** Next document number, for example Q-0007. Counting on one document keeps concurrent numbers unique. */
export async function nextNumber(req, counter, prefix) {
  const path = `counters.${counter}`;
  const organization = await Organization.findOneAndUpdate(
    { _id: req.auth.organization._id },
    { $inc: { [path]: 1 } },
    { returnDocument: 'after' },
  );
  return `${prefix}-${String(organization.get(path)).padStart(4, '0')}`;
}

/** Active members whose role includes a permission, with the user's name loaded. */
export async function membersWith(permission, filter = {}) {
  const members = await Membership.find({ ...filter, status: 'active' })
    .populate('roleId')
    .populate('userId', 'name');
  return members.filter((m) => m.userId && permissionsOf(m.roleId).includes(permission));
}

/** Notifies people about someone else's action. The acting user is skipped. */
export async function notify(req, userIds, type, message, link) {
  const others = [...new Set(userIds.map(String))].filter((id) => !req.auth.user._id.equals(id));
  if (others.length) await Notification.insertMany(others.map((userId) => ({ userId, type, message, link })));
}
