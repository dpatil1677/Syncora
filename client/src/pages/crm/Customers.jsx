import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ExportButton } from '../../components/ExportButton.jsx';
import { Button, Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Table, Tabs } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { query, useDebounced, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { OwnerField, ownerOf, RecordLink, SearchBox } from './shared.jsx';

export function CustomerModal({ customer, onClose, onDone }) {
  const save = ({ ownerId, ...values }) => {
    const body = { ...values, ...ownerOf({ ownerId }) };
    return customer ? api.put(`/crm/customers/${customer.id}`, body, editing(customer)) : api.post('/crm/customers', body);
  };
  return (
    <FormModal title={customer ? 'Edit customer' : 'Add customer'} submitLabel={customer ? 'Save changes' : 'Add customer'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field label="Name" name="name" defaultValue={customer?.name} error={errors.name} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email" name="email" type="email" defaultValue={customer?.email} error={errors.email} />
            <Field label="Phone" name="phone" type="tel" defaultValue={customer?.phone} error={errors.phone} />
            <Field label="Website" name="website" type="url" placeholder="https://" defaultValue={customer?.website} error={errors.website} />
            <OwnerField current={customer?.owner} error={errors.ownerId} />
          </div>
          <Field label="Address" name="address" defaultValue={customer?.address} error={errors.address} hint="Printed on quotations." />
        </>
      )}
    </FormModal>
  );
}

const views = {
  customers: {
    label: 'Companies',
    columns: ['Name', 'Email', 'Phone', 'Owner'],
    row: (c) => [<RecordLink key="n" to={`/app/crm/customers/${c.id}`}>{c.name}</RecordLink>, c.email, c.phone, c.owner?.name],
  },
  contacts: {
    label: 'Contacts',
    columns: ['Name', 'Customer', 'Email', 'Phone'],
    row: (c) => [
      <span key="n">
        <span className="block font-medium">{c.name}</span>
        <span className="block text-muted">{c.title}</span>
      </span>,
      c.customer && <RecordLink key="c" to={`/app/crm/customers/${c.customer.id}`}>{c.customer.name}</RecordLink>,
      c.email,
      c.phone,
    ],
  },
};

function List({ view }) {
  const { columns, row } = views[view];
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(text);
  const resource = useResource(`/crm/${view}?${query({ q, page })}`);
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label={`Search ${view}`}
          value={text}
          onChange={(value) => {
            setText(value);
            setPage(1);
          }}
        />
        <ExportButton path={`/crm/${view}`} filters={{ q }} name={view} />
      </div>
      <Panel>
        <Resource of={resource}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title={q ? `No ${view} match` : `No ${view} yet`}>{q ? 'Try another search.' : 'Winning a deal adds its customer and contact here.'}</Empty>
            ) : (
              <>
                <Table columns={columns}>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      {row(item).map((value, i) => (
                        <Cell key={columns[i]}>{value}</Cell>
                      ))}
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={setPage} />
              </>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}

export default function Customers() {
  const can = useCan();
  const navigate = useNavigate();
  const [view, setView] = useState('customers');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Customers" description="Companies you work with, and the people there.">
        {can('crm.write') && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            Add customer
          </Button>
        )}
      </PageHeader>
      <Tabs label="Show" value={view} onChange={setView} of={Object.fromEntries(Object.entries(views).map(([key, { label }]) => [key, label]))} />
      <List key={view} view={view} />
      {adding && <CustomerModal onClose={() => setAdding(false)} onDone={({ customer }) => navigate(`/app/crm/customers/${customer.id}`)} />}
    </>
  );
}
