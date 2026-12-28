import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Button, ConfirmModal, Details, Field, FormModal, PageHeader, Panel, Resource } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, useAction, useResource } from '../../lib/hooks.js';
import { formatMoney, toInput, toMinor } from '../../lib/money.js';
import { useCan } from '../../lib/store.js';
import { ActivityPanel } from './ActivityList.jsx';
import { LeadModal } from './Leads.jsx';
import { BackLink, RecordLink, StatusBadge } from './shared.jsx';

function ConvertModal({ lead, onClose, onDone }) {
  const save = ({ title, amount, expectedCloseDate }) =>
    api.post(`/crm/leads/${lead.id}/convert`, {
      title,
      amount: toMinor(amount, lead.currency),
      expectedCloseDate: expectedCloseDate || null,
    });
  return (
    <FormModal title="Convert to deal" submitLabel="Create deal" onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field label="Deal title" name="title" defaultValue={lead.company || lead.name} error={errors.title} />
          <Field label={`Value (${lead.currency})`} name="amount" inputMode="decimal" defaultValue={toInput(lead.budget, lead.currency)} error={errors.amount && 'Enter a valid amount'} />
          <Field label="Expected close" name="expectedCloseDate" type="date" error={errors.expectedCloseDate} />
        </>
      )}
    </FormModal>
  );
}

export default function LeadDetail({ id }) {
  const can = useCan();
  const navigate = useNavigate();
  const resource = useResource(`/crm/leads/${id}`);
  const removal = useAction();
  const [dialog, setDialog] = useState(null);
  const close = () => {
    setDialog(null);
    removal.clear();
  };
  const remove = async () => {
    if ((await removal.run(() => api.delete(`/crm/leads/${id}`))).ok) navigate('/app/crm/leads', { replace: true });
  };
  return (
    <>
      <BackLink to="/app/crm/leads">Leads</BackLink>
      <Resource of={resource}>
        {({ lead }) => {
          const editable = can('crm.write') && lead.status !== 'converted';
          return (
            <>
              <PageHeader title={lead.name} description={lead.company}>
                {editable && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" onClick={() => setDialog('delete')}>
                      Delete
                    </Button>
                    <Button variant="secondary" onClick={() => setDialog('edit')}>
                      Edit
                    </Button>
                    <Button onClick={() => setDialog('convert')}>Convert to deal</Button>
                  </div>
                )}
              </PageHeader>
              {lead.dealId && (
                <div className="mb-4">
                  <Alert tone="info">
                    This lead became a deal. <RecordLink to={`/app/crm/deals/${lead.dealId}`}>Open the deal</RecordLink>
                  </Alert>
                </div>
              )}
              <Panel className="p-5">
                <Details
                  items={[
                    ['Status', <StatusBadge key="s" value={lead.status} />],
                    ['Owner', lead.owner?.name],
                    ['Email', lead.email],
                    ['Phone', lead.phone],
                    ['Budget', lead.budget === null ? '' : formatMoney(lead.budget, lead.currency)],
                    ['Source', lead.source],
                    ['Added', formatDate(lead.createdAt)],
                    ['Requirements', lead.requirements],
                  ]}
                />
              </Panel>
              <ActivityPanel target={{ leadId: id }} canAdd={lead.status !== 'converted'} />
              {dialog === 'edit' && (
                <LeadModal
                  lead={lead}
                  onClose={close}
                  onDone={() => {
                    close();
                    resource.reload();
                  }}
                />
              )}
              {dialog === 'convert' && <ConvertModal lead={lead} onClose={close} onDone={({ dealId }) => navigate(`/app/crm/deals/${dealId}`)} />}
              {dialog === 'delete' && (
                <ConfirmModal title={`Delete ${lead.name}?`} confirmLabel="Delete lead" action={removal} onClose={close} onConfirm={remove}>
                  The lead and its activity are removed. This cannot be undone.
                </ConfirmModal>
              )}
            </>
          );
        }}
      </Resource>
    </>
  );
}
