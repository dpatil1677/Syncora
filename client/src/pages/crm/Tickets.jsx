import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ExportButton } from '../../components/ExportButton.jsx';
import { Badge, Button, Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { formatDate, query, useDebounced, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { CustomerPicker, FilterSelect, Options, OwnerField, RecordLink, SearchBox, StatusBadge, TICKET_PRIORITIES, TICKET_STATUSES } from './shared.jsx';

export const PriorityBadge = ({ value }) => <Badge tone={value === 'urgent' || value === 'high' ? 'bad' : 'neutral'}>{TICKET_PRIORITIES[value]}</Badge>;

/** Adds a ticket, for a known or chosen customer, or edits one. */
export function TicketModal({ ticket, customer, onClose, onDone }) {
  const save = ({ subject, description, priority, assigneeId, customerId }) => {
    const body = { subject, description, priority, ...(assigneeId && { assigneeId }) };
    return ticket ? api.put(`/crm/tickets/${ticket.id}`, body, editing(ticket)) : api.post('/crm/tickets', { ...body, customerId: customer?.id ?? customerId });
  };
  return (
    <FormModal title={ticket ? `Edit ${ticket.number}` : 'Add ticket'} submitLabel={ticket ? 'Save changes' : 'Add ticket'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          {!ticket && !customer && <CustomerPicker error={errors.customerId && 'Choose a customer'} />}
          <Field label="Subject" name="subject" defaultValue={ticket?.subject} error={errors.subject} />
          <Field as="textarea" rows={5} label="Description" name="description" defaultValue={ticket?.description} error={errors.description} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field as="select" label="Priority" name="priority" defaultValue={ticket?.priority ?? 'normal'}>
              <Options of={TICKET_PRIORITIES} />
            </Field>
            <OwnerField label="Assigned to" name="assigneeId" current={ticket?.assignee} error={errors.assigneeId} />
          </div>
        </>
      )}
    </FormModal>
  );
}

export default function Tickets() {
  const can = useCan();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ status: 'unresolved', priority: '', who: 'everyone', page: 1 });
  const [adding, setAdding] = useState(false);
  const q = useDebounced(text);
  const tickets = useResource(`/crm/tickets?${query({ q, ...filter })}`);
  const set = (change) => setFilter((f) => ({ ...f, page: 1, ...change }));
  return (
    <>
      <PageHeader title="Tickets" description="Customer issues, from the first report to the fix.">
        {can('crm.write') && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            Add ticket
          </Button>
        )}
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search tickets"
          value={text}
          onChange={(value) => {
            setText(value);
            set({});
          }}
        />
        <FilterSelect label="Status" value={filter.status} onChange={(status) => set({ status })}>
          <option value="unresolved">Not resolved</option>
          <Options of={TICKET_STATUSES} />
          <option value="">Any status</option>
        </FilterSelect>
        <FilterSelect label="Priority" value={filter.priority} onChange={(priority) => set({ priority })}>
          <option value="">Any priority</option>
          <Options of={TICKET_PRIORITIES} />
        </FilterSelect>
        <FilterSelect label="Assigned to" value={filter.who} onChange={(who) => set({ who })}>
          <Options of={{ everyone: 'Assigned to anyone', me: 'Assigned to me' }} />
        </FilterSelect>
        <ExportButton path="/crm/tickets" filters={{ q, ...filter }} name="tickets" />
      </div>
      <Panel>
        <Resource of={tickets}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No tickets here">Try another filter, or add a ticket when a customer reports an issue.</Empty>
            ) : (
              <>
                <Table columns={['Ticket', 'Customer', 'Status', 'Priority', 'Assigned to', 'Updated']}>
                  {data.items.map((t) => (
                    <tr key={t.id}>
                      <Cell className="min-w-48">
                        <RecordLink to={`/app/crm/tickets/${t.id}`}>{t.subject}</RecordLink>
                        <span className="block text-muted">{t.number}</span>
                      </Cell>
                      <Cell>{t.customer?.name}</Cell>
                      <Cell>
                        <StatusBadge value={t.status} />
                      </Cell>
                      <Cell>
                        <PriorityBadge value={t.priority} />
                      </Cell>
                      <Cell>{t.assignee?.name}</Cell>
                      <Cell className="whitespace-nowrap">{formatDate(t.updatedAt)}</Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={(page) => set({ page })} />
              </>
            )
          }
        </Resource>
      </Panel>
      {adding && <TicketModal onClose={() => setAdding(false)} onDone={({ ticket }) => navigate(`/app/crm/tickets/${ticket.id}`)} />}
    </>
  );
}
