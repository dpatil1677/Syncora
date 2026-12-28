import { useState } from 'react';
import { Badge, Field } from '../../components/ui.jsx';
import { query, useDebounced, useResource } from '../../lib/hooks.js';
import { useCan, useSession } from '../../lib/store.js';

export { BackLink, FilterSelect, Options, RecordLink, SearchBox } from '../../components/records.jsx';

export const STAGES = {
  qualification: 'Qualification',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
  won: 'Won',
  lost: 'Lost',
};
export const isOpen = (stage) => stage !== 'won' && stage !== 'lost';
export const LEAD_STATUSES = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  unqualified: 'Unqualified',
  converted: 'Converted',
};
export const QUOTATION_STATUSES = { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected' };
export const TICKET_STATUSES = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting for customer', resolved: 'Resolved' };
export const TICKET_PRIORITIES = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

const tones = { won: 'good', accepted: 'good', qualified: 'good', converted: 'good', resolved: 'good', lost: 'bad', rejected: 'bad' };
const labels = { ...STAGES, ...LEAD_STATUSES, ...QUOTATION_STATUSES, ...TICKET_STATUSES };
export const StatusBadge = ({ value }) => <Badge tone={tones[value]}>{labels[value]}</Badge>;
export const QuotationBadge = ({ quotation }) =>
  quotation.expired ? <Badge tone="bad">Expired</Badge> : <StatusBadge value={quotation.status} />;

/** Sales people, only for users who may see or assign other people's records. */
export function useOwners() {
  const can = useCan();
  return useResource(can('crm.all') ? '/crm/owners' : null).data?.items ?? [];
}
export function OwnerField({ current, error, label = 'Owner', name = 'ownerId' }) {
  const owners = useOwners();
  const { user } = useSession();
  const can = useCan();
  if (!can('crm.all') || owners.length === 0) return null;
  const listed = current && !owners.some((o) => o.id === current.id) ? [current, ...owners] : owners;
  const self = owners.some((o) => o.id === user.id) ? user.id : '';
  return (
    // The key applies the default once the list has arrived.
    <Field key={listed.length} as="select" label={label} name={name} defaultValue={current?.id ?? self} error={error}>
      {!current && !self && <option value="">Choose a person</option>}
      {listed.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </Field>
  );
}
/** Leaves ownerId out when the form did not offer it, so the API keeps the current owner. */
export const ownerOf = (values) => (values.ownerId ? { ownerId: values.ownerId } : {});

/** Search plus choice, so it works with any number of customers. Submits as customerId. */
export function CustomerPicker({ error, emptyLabel = 'Choose a customer' }) {
  const [text, setText] = useState('');
  const customers = useResource(`/crm/customers?${query({ q: useDebounced(text) })}`);
  const { items = [], total = 0 } = customers.data ?? {};
  return (
    <>
      <Field label="Find a customer" type="search" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} hint={total > items.length ? `Showing ${items.length} of ${total}. Search to narrow the list.` : undefined} />
      <Field as="select" label="Customer" name="customerId" defaultValue="" error={error}>
        <option value="">{emptyLabel}</option>
        {items.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Field>
    </>
  );
}
