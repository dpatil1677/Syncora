import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Cell, ConfirmModal, Details, Empty, Field, FormModal, PageHeader, Panel, Resource, Section, Table } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { useAction, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { useCan } from '../../lib/store.js';
import { ActivityPanel } from './ActivityList.jsx';
import { CustomerModal } from './Customers.jsx';
import { DealModal } from './Deals.jsx';
import { InvoiceTable } from '../erp/Invoices.jsx';
import { ProjectBadge } from '../erp/shared.jsx';
import { BackLink, RecordLink, StatusBadge } from './shared.jsx';
import { PriorityBadge, TicketModal } from './Tickets.jsx';

function ContactModal({ customerId, contact, onClose, onDone }) {
  const save = (values) => (contact ? api.put(`/crm/contacts/${contact.id}`, values, editing(contact)) : api.post(`/crm/customers/${customerId}/contacts`, values));
  return (
    <FormModal title={contact ? 'Edit contact' : 'Add contact'} submitLabel={contact ? 'Save changes' : 'Add contact'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field label="Name" name="name" defaultValue={contact?.name} error={errors.name} />
          <Field label="Job title" name="title" defaultValue={contact?.title} error={errors.title} />
          <Field label="Email" name="email" type="email" defaultValue={contact?.email} error={errors.email} />
          <Field label="Phone" name="phone" type="tel" defaultValue={contact?.phone} error={errors.phone} />
        </>
      )}
    </FormModal>
  );
}

export default function CustomerDetail({ id }) {
  const can = useCan();
  const navigate = useNavigate();
  const resource = useResource(`/crm/customers/${id}`);
  const removal = useAction();
  const [dialog, setDialog] = useState(null);
  const writable = can('crm.write');
  const close = () => {
    setDialog(null);
    removal.clear();
  };
  const done = () => {
    close();
    resource.reload();
  };
  const remove = async () => {
    const isContact = dialog.type === 'deleteContact';
    const path = isContact ? `/crm/contacts/${dialog.contact.id}` : `/crm/customers/${id}`;
    if (!(await removal.run(() => api.delete(path))).ok) return;
    if (isContact) done();
    else navigate('/app/crm/customers', { replace: true });
  };
  return (
    <>
      <BackLink to="/app/crm/customers">Customers</BackLink>
      <Resource of={resource}>
        {({ customer, contacts, deals, quotations, tickets, projects, invoices }) => (
          <>
            <PageHeader title={customer.name}>
              {writable && (
                <div className="flex gap-2">
                  {deals.length === 0 && tickets.length === 0 && (
                    <Button variant="ghost" onClick={() => setDialog({ type: 'delete' })}>
                      Delete
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => setDialog({ type: 'edit' })}>
                    Edit
                  </Button>
                </div>
              )}
            </PageHeader>
            <Panel className="p-5">
              <Details
                items={[
                  ['Owner', customer.owner?.name],
                  ['Email', customer.email],
                  ['Phone', customer.phone],
                  [
                    'Website',
                    customer.website && (
                      <a key="w" href={customer.website} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                        {customer.website}
                      </a>
                    ),
                  ],
                  ['Address', customer.address],
                ]}
              />
            </Panel>
            <Section
              title="Contacts"
              action={
                writable && (
                  <Button variant="secondary" onClick={() => setDialog({ type: 'contact' })}>
                    <Plus aria-hidden className="size-4" />
                    Add contact
                  </Button>
                )
              }
            >
              <Panel>
                {contacts.length === 0 ? (
                  <Empty title="No contacts yet" />
                ) : (
                  <Table columns={['Name', 'Email', 'Phone', 'Actions']}>
                    {contacts.map((c) => (
                      <tr key={c.id}>
                        <Cell>
                          <span className="block font-medium">{c.name}</span>
                          <span className="block text-muted">{c.title}</span>
                        </Cell>
                        <Cell>{c.email}</Cell>
                        <Cell>{c.phone}</Cell>
                        <Cell className="text-right whitespace-nowrap">
                          {writable && (
                            <>
                              <Button variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setDialog({ type: 'contact', contact: c })}>
                                Edit
                              </Button>
                              <Button variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => setDialog({ type: 'deleteContact', contact: c })}>
                                Delete
                              </Button>
                            </>
                          )}
                        </Cell>
                      </tr>
                    ))}
                  </Table>
                )}
              </Panel>
            </Section>
            <Section
              title="Deals and quotations"
              action={
                writable && (
                  <Button variant="secondary" onClick={() => setDialog({ type: 'deal' })}>
                    <Plus aria-hidden className="size-4" />
                    Add deal
                  </Button>
                )
              }
            >
              <Panel>
                {deals.length === 0 ? (
                  <Empty title="No deals yet" />
                ) : (
                  <Table columns={['Deal or quotation', 'Status', 'Value', 'Owner']}>
                    {deals.map((d) => (
                      <tr key={d.id}>
                        <Cell>{d.canOpen ? <RecordLink to={`/app/crm/deals/${d.id}`}>{d.title}</RecordLink> : <span className="font-medium">{d.title}</span>}</Cell>
                        <Cell>
                          <StatusBadge value={d.stage} />
                        </Cell>
                        <Cell className="tabular-nums">{formatMoney(d.amount, d.currency)}</Cell>
                        <Cell>{d.owner?.name}</Cell>
                      </tr>
                    ))}
                    {quotations.map((q) => (
                      <tr key={q.id}>
                        <Cell>{q.canOpen ? <RecordLink to={`/app/crm/quotations/${q.id}`}>{q.number}</RecordLink> : q.number}</Cell>
                        <Cell>
                          <StatusBadge value={q.status} />
                        </Cell>
                        <Cell className="tabular-nums">{formatMoney(q.total, q.currency)}</Cell>
                        <Cell />
                      </tr>
                    ))}
                  </Table>
                )}
              </Panel>
            </Section>
            {projects.length > 0 && (
              <Section title="Projects">
                <Panel>
                  <Table columns={['Project', 'Status']}>
                    {projects.map((p) => (
                      <tr key={p.id}>
                        <Cell>
                          {p.canOpen ? <RecordLink to={`/app/erp/projects/${p.id}`}>{p.name}</RecordLink> : p.name}
                          <span className="block text-muted">{p.number}</span>
                        </Cell>
                        <Cell>
                          <ProjectBadge status={p.status} />
                        </Cell>
                      </tr>
                    ))}
                  </Table>
                </Panel>
              </Section>
            )}
            {invoices.length > 0 && (
              <Section title="Invoices">
                <Panel>
                  <InvoiceTable items={invoices} />
                </Panel>
              </Section>
            )}
            <Section
              title="Support tickets"
              action={
                writable && (
                  <Button variant="secondary" onClick={() => setDialog({ type: 'ticket' })}>
                    <Plus aria-hidden className="size-4" />
                    Add ticket
                  </Button>
                )
              }
            >
              <Panel>
                {tickets.length === 0 ? (
                  <Empty title="No tickets yet" />
                ) : (
                  <Table columns={['Ticket', 'Status', 'Priority', 'Assigned to']}>
                    {tickets.map((t) => (
                      <tr key={t.id}>
                        <Cell>
                          <RecordLink to={`/app/crm/tickets/${t.id}`}>{t.subject}</RecordLink>
                          <span className="block text-muted">{t.number}</span>
                        </Cell>
                        <Cell>
                          <StatusBadge value={t.status} />
                        </Cell>
                        <Cell>
                          <PriorityBadge value={t.priority} />
                        </Cell>
                        <Cell>{t.assignee?.name}</Cell>
                      </tr>
                    ))}
                  </Table>
                )}
              </Panel>
            </Section>
            <ActivityPanel target={{ customerId: id }} />
            {dialog?.type === 'edit' && <CustomerModal customer={customer} onClose={close} onDone={done} />}
            {dialog?.type === 'contact' && <ContactModal customerId={id} contact={dialog.contact} onClose={close} onDone={done} />}
            {dialog?.type === 'deal' && <DealModal customer={customer} onClose={close} onDone={({ deal }) => navigate(`/app/crm/deals/${deal.id}`)} />}
            {dialog?.type === 'ticket' && <TicketModal customer={customer} onClose={close} onDone={({ ticket }) => navigate(`/app/crm/tickets/${ticket.id}`)} />}
            {(dialog?.type === 'delete' || dialog?.type === 'deleteContact') && (
              <ConfirmModal title={`Delete ${dialog.contact?.name ?? customer.name}?`} confirmLabel="Delete" action={removal} onClose={close} onConfirm={remove}>
                {dialog.contact ? 'This contact is removed.' : 'The customer, its contacts and its activity are removed.'} This cannot be undone.
              </ConfirmModal>
            )}
          </>
        )}
      </Resource>
    </>
  );
}
