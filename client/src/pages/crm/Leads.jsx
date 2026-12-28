import { Plus, Upload } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ExportButton } from '../../components/ExportButton.jsx';
import { Button, Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { query, useDebounced, useResource } from '../../lib/hooks.js';
import { formatMoney, toInput, toMinor } from '../../lib/money.js';
import { useCan, useSession } from '../../lib/store.js';
import { ImportLeads } from './ImportLeads.jsx';
import { FilterSelect, LEAD_STATUSES, Options, OwnerField, ownerOf, RecordLink, SearchBox, StatusBadge } from './shared.jsx';

// Converting a lead sets its last status.
const { converted: _converted, ...editableStatuses } = LEAD_STATUSES;

export function LeadModal({ lead, onClose, onDone }) {
  const { organization } = useSession();
  const currency = lead?.currency ?? organization.settings.currency;
  const save = ({ budget, ownerId, ...values }) => {
    const body = { ...values, budget: toMinor(budget, currency), ...ownerOf({ ownerId }) };
    return lead ? api.put(`/crm/leads/${lead.id}`, body, editing(lead)) : api.post('/crm/leads', body);
  };
  return (
    <FormModal title={lead ? 'Edit lead' : 'Add lead'} submitLabel={lead ? 'Save changes' : 'Add lead'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" name="name" defaultValue={lead?.name} error={errors.name} />
            <Field label="Company" name="company" defaultValue={lead?.company} error={errors.company} />
            <Field label="Email" name="email" type="email" defaultValue={lead?.email} error={errors.email} />
            <Field label="Phone" name="phone" type="tel" defaultValue={lead?.phone} error={errors.phone} />
            <Field label="Source" name="source" defaultValue={lead?.source} placeholder="Website, referral" error={errors.source} />
            <Field label={`Budget (${currency})`} name="budget" inputMode="decimal" defaultValue={toInput(lead?.budget, currency)} error={errors.budget} />
            <Field as="select" label="Status" name="status" defaultValue={lead?.status ?? 'new'}>
              <Options of={editableStatuses} />
            </Field>
            <OwnerField current={lead?.owner} error={errors.ownerId} />
          </div>
          <Field as="textarea" rows={4} label="Requirements" name="requirements" defaultValue={lead?.requirements} error={errors.requirements} />
        </>
      )}
    </FormModal>
  );
}

export default function Leads() {
  const can = useCan();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const q = useDebounced(text);
  const leads = useResource(`/crm/leads?${query({ q, status, page })}`);
  return (
    <>
      <PageHeader title="Leads" description="People and companies who asked about your work.">
        {can('crm.write') && (
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setImporting(true)}>
              <Upload aria-hidden className="size-4" />
              Import
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden className="size-4" />
              Add lead
            </Button>
          </div>
        )}
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search leads"
          value={text}
          onChange={(value) => {
            setText(value);
            setPage(1);
          }}
        />
        <FilterSelect
          label="Status"
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        >
          <option value="">Any status</option>
          <Options of={LEAD_STATUSES} />
        </FilterSelect>
        <ExportButton path="/crm/leads" filters={{ q, status }} name="leads" />
      </div>
      <Panel>
        <Resource of={leads}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title={q || status ? 'No leads match' : 'No leads yet'}>{q || status ? 'Try another search or status.' : 'Add your first inquiry to start tracking it.'}</Empty>
            ) : (
              <>
                <Table columns={['Name', 'Status', 'Budget', 'Source', 'Owner']}>
                  {data.items.map((l) => (
                    <tr key={l.id}>
                      <Cell>
                        <RecordLink to={`/app/crm/leads/${l.id}`}>{l.name}</RecordLink>
                        <span className="block text-muted">{l.company}</span>
                      </Cell>
                      <Cell>
                        <StatusBadge value={l.status} />
                      </Cell>
                      <Cell className="tabular-nums">{l.budget === null ? '' : formatMoney(l.budget, l.currency)}</Cell>
                      <Cell>{l.source}</Cell>
                      <Cell>{l.owner?.name}</Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={setPage} />
              </>
            )
          }
        </Resource>
      </Panel>
      {importing && (
        <ImportLeads
          onClose={() => setImporting(false)}
          onDone={() => {
            setImporting(false);
            leads.reload();
          }}
        />
      )}
      {adding && <LeadModal onClose={() => setAdding(false)} onDone={({ lead }) => navigate(`/app/crm/leads/${lead.id}`)} />}
    </>
  );
}
