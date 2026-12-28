import { Badge, Field } from '../../components/ui.jsx';
import { useResource } from '../../lib/hooks.js';
import { useSession } from '../../lib/store.js';
import { formatPeriod } from '../hr/shared.jsx';

export const PROJECT_STATUSES = { planned: 'Planned', active: 'Active', on_hold: 'On hold', completed: 'Completed', cancelled: 'Cancelled' };
export const TASK_STATUSES = { todo: 'To do', in_progress: 'In progress', in_review: 'In review', done: 'Done' };
export const TASK_PRIORITIES = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
export const INVOICE_STATES = { draft: 'Draft', unpaid: 'Unpaid', partly_paid: 'Partly paid', overdue: 'Overdue', paid: 'Paid', void: 'Void' };
export const PAYMENT_METHODS = { bank_transfer: 'Bank transfer', upi: 'UPI', card: 'Card', cash: 'Cash', cheque: 'Cheque', other: 'Other' };
export const EXPENSE_CATEGORIES = {
  contractors: 'Contractors', software: 'Software', equipment: 'Equipment', travel: 'Travel', office: 'Office and utilities', marketing: 'Marketing', other: 'Other',
};
/** Salaries come only from approved payroll, so nobody can choose them in a form. */
export const ALL_EXPENSE_CATEGORIES = { ...EXPENSE_CATEGORIES, salaries: 'Salaries' };
export const EXPENSE_STATUSES = { pending: 'Awaiting approval', approved: 'Approved', rejected: 'Rejected' };
const MILESTONE_STATUSES = { pending: 'Pending', completed: 'Awaiting approval', approved: 'Approved' };

export const isClosed = (status) => status === 'completed' || status === 'cancelled';

export const ProjectBadge = ({ status }) => <Badge tone={status === 'completed' ? 'good' : 'neutral'}>{PROJECT_STATUSES[status]}</Badge>;
export const InvoiceBadge = ({ state }) => <Badge tone={{ paid: 'good', overdue: 'bad' }[state]}>{INVOICE_STATES[state]}</Badge>;
export const ExpenseBadge = ({ status }) => <Badge tone={{ approved: 'good', rejected: 'bad' }[status]}>{EXPENSE_STATUSES[status]}</Badge>;
export const MilestoneBadge = ({ milestone: { status, invoice } }) => (
  <Badge tone={status === 'approved' ? 'good' : 'neutral'}>{invoice ? 'Invoiced' : MILESTONE_STATUSES[status]}</Badge>
);

/** A choice of people for one role: 'assignee' or 'manager'. */
export function PersonField({ role, label, name, current, error }) {
  const { user } = useSession();
  const people = useResource(`/erp/people?role=${role}`).data?.items ?? [];
  const listed = current && !people.some((p) => p.id === current.id) ? [current, ...people] : people;
  return (
    // The key applies the default once the list has arrived.
    <Field key={listed.length} as="select" label={label} name={name} defaultValue={current?.id ?? (people.some((p) => p.id === user.id) ? user.id : '')} error={error}>
      {!current && <option value="">Choose a person</option>}
      {listed.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {p.away?.length > 0 && ` (away ${p.away.map(formatPeriod).join('; ')})`}
        </option>
      ))}
    </Field>
  );
}
