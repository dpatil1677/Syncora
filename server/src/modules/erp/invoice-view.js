import { presentItems } from '../../core/line-items.js';
import { todayIn } from '../../core/money.js';

export const today = (req) => todayIn(req.auth.organization.settings.timezone);

/** One word for where an invoice stands, from its stored status, balance and due date. */
function stateOf(invoice, now) {
  if (invoice.status !== 'issued') return invoice.status;
  if (invoice.balance === 0) return 'paid';
  if (invoice.dueDate < now) return 'overdue';
  return invoice.balance < invoice.total ? 'partly_paid' : 'unpaid';
}

/** The matching database filter for each state, for lists. 'outstanding' is everything still owed. */
export const stateFilter = (state, now) =>
  ({
    draft: { status: 'draft' },
    void: { status: 'void' },
    paid: { status: 'issued', balance: 0 },
    outstanding: { status: 'issued', balance: { $gt: 0 } },
    overdue: { status: 'issued', balance: { $gt: 0 }, dueDate: { $lt: now } },
  })[state] ?? {};

export const invoiceSummary = (i, req) => ({
  id: i.id,
  version: i.__v ?? 0,
  number: i.number,
  state: stateOf(i, today(req)),
  currency: i.currency,
  total: i.total,
  paid: i.status === 'issued' ? i.total - i.balance : 0,
  balance: i.balance,
  dueDate: i.dueDate,
  issuedOn: i.issuedOn,
  customer: i.customerId?.name ? { id: i.customerId.id, name: i.customerId.name } : undefined,
  project: i.projectId?.name ? { id: i.projectId.id, name: i.projectId.name } : undefined,
});

export const presentInvoice = (i, req) => ({
  ...invoiceSummary(i, req),
  milestone: i.milestoneId?.name ? { id: i.milestoneId.id, name: i.milestoneId.name } : null,
  items: presentItems(i.items),
  subtotal: i.subtotal,
  tax: i.tax,
  notes: i.notes,
  voidReason: i.voidReason,
  recipient: i.recipient?.name ?? i.customerId?.name ?? '',
  recipientEmail: i.recipient?.email ?? i.customerId?.email ?? '',
});
