import clsx from 'clsx';
import { useRef, useState } from 'react';
import { Alert, Button, Details, Empty, Field, FormError, FormModal, PageHeader, Panel, Resource, Section } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, formValues, useAction, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { BackLink, FilterSelect, Options, RecordLink, StatusBadge, TICKET_STATUSES } from './shared.jsx';
import { PriorityBadge, TicketModal } from './Tickets.jsx';
import { brand } from '../../brand.js';

const KINDS = { to_customer: 'Reply to customer', from_customer: 'Customer said', internal: 'Internal note' };

function ReplyForm({ ticketId, onDone }) {
  const form = useRef(null);
  const action = useAction();
  const submit = async (event) => {
    const values = formValues(event);
    if ((await action.run(() => api.post(`/crm/tickets/${ticketId}/replies`, values))).ok) {
      form.current.reset();
      onDone();
    }
  };
  return (
    <form ref={form} onSubmit={submit} noValidate className="space-y-4 border-t border-line p-4">
      <FormError error={action.error} />
      <Field as="select" label="Type" name="kind" className="max-w-60">
        <Options of={KINDS} />
      </Field>
      <Field as="textarea" rows={4} label="Message" name="body" error={action.fields.body} hint={`Saved to this ticket only. ${brand.name} does not email it to the customer.`} />
      <Button type="submit" busy={action.busy}>
        Add to ticket
      </Button>
    </form>
  );
}

export default function TicketDetail({ id }) {
  const can = useCan();
  const resource = useResource(`/crm/tickets/${id}`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const writable = can('crm.write');
  const done = () => {
    setDialog(null);
    resource.reload();
  };
  const changeStatus = async (status) => {
    if (status === 'resolved') setDialog('resolve');
    else if ((await action.run(() => api.patch(`/crm/tickets/${id}/status`, { status }))).ok) resource.reload();
  };
  return (
    <>
      <BackLink to="/app/crm/tickets">Tickets</BackLink>
      <Resource of={resource}>
        {({ ticket, replies }) => {
          const resolved = ticket.status === 'resolved';
          return (
            <>
              <PageHeader title={ticket.subject} description={ticket.number}>
                {writable && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => setDialog('edit')}>
                      Edit
                    </Button>
                    {resolved ? (
                      <Button variant="secondary" busy={action.busy} onClick={() => changeStatus('open')}>
                        Reopen ticket
                      </Button>
                    ) : (
                      <>
                        <FilterSelect label="Status" value={ticket.status} onChange={changeStatus}>
                          <Options of={TICKET_STATUSES} />
                        </FilterSelect>
                        <Button onClick={() => setDialog('resolve')}>Resolve</Button>
                      </>
                    )}
                  </div>
                )}
              </PageHeader>
              <div className="mb-4 space-y-3 empty:hidden">
                <FormError error={action.error} />
                {resolved && (
                  <Alert tone="info">
                    <span className="font-semibold">Resolved {formatDate(ticket.resolvedAt)}</span>
                    <span className="mt-1 block break-words whitespace-pre-line">{ticket.resolution}</span>
                  </Alert>
                )}
              </div>
              <Panel className="p-5">
                <Details
                  items={[
                    ['Status', <StatusBadge key="s" value={ticket.status} />],
                    ['Priority', <PriorityBadge key="p" value={ticket.priority} />],
                    ['Customer', ticket.canOpenCustomer ? <RecordLink key="c" to={`/app/crm/customers/${ticket.customer.id}`}>{ticket.customer.name}</RecordLink> : ticket.customer.name],
                    ['Assigned to', ticket.assignee?.name],
                    ['Added', formatDate(ticket.createdAt, undefined, true)],
                    ['Description', ticket.description],
                  ]}
                />
              </Panel>
              <Section title="Conversation">
                <Panel>
                  {replies.length === 0 ? (
                    <Empty title="Nothing recorded yet" />
                  ) : (
                    <ol className="divide-y divide-line">
                      {replies.map((r) => (
                        <li key={r.id} className={clsx('p-4 text-sm', r.kind === 'internal' && 'bg-paper')}>
                          <p className="flex flex-wrap gap-x-2 text-muted">
                            <span className="font-semibold text-ink">{KINDS[r.kind]}</span>
                            <span>{r.kind === 'from_customer' ? `recorded by ${r.author?.name}` : r.author?.name}</span>
                            <span>{formatDate(r.createdAt, undefined, true)}</span>
                          </p>
                          <p className="mt-1.5 break-words whitespace-pre-line">{r.body}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                  {writable && !resolved && <ReplyForm ticketId={id} onDone={resource.reload} />}
                </Panel>
              </Section>
              {dialog === 'edit' && <TicketModal ticket={ticket} onClose={() => setDialog(null)} onDone={done} />}
              {dialog === 'resolve' && (
                <FormModal
                  title={`Resolve ${ticket.number}`}
                  submitLabel="Resolve ticket"
                  onClose={() => setDialog(null)}
                  onSubmit={({ resolution }) => api.patch(`/crm/tickets/${id}/status`, { status: 'resolved', resolution })}
                  onDone={done}
                >
                  {(errors) => <Field as="textarea" rows={4} label="How was it resolved?" name="resolution" error={errors.resolution} />}
                </FormModal>
              )}
            </>
          );
        }}
      </Resource>
    </>
  );
}
