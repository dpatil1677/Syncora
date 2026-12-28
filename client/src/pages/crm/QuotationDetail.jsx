import { Download } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { daysFromNow, downloadPdf, LineItemEditor, LineItemTable, Totals, useLineItems } from '../../components/line-items.jsx';
import { Alert, Button, ConfirmModal, Empty, Field, FormError, FormModal, PageHeader, Panel, Resource } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { formatDate, formValues, useAction, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { BackLink, isOpen, QuotationBadge, RecordLink } from './shared.jsx';

function QuotationForm({ quotation, dealId, currency, onDone, onCancel }) {
  const action = useAction();
  const lines = useLineItems(quotation?.items, currency);
  const { fields } = action;
  const submit = async (event) => {
    const { validUntil, notes } = formValues(event);
    const body = { items: lines.items, validUntil, notes };
    const { ok, result } = await action.run(() => (quotation ? api.put(`/crm/quotations/${quotation.id}`, body, editing(quotation)) : api.post('/crm/quotations', { ...body, dealId })));
    if (ok) onDone(result.data.quotation);
  };
  const [defaultDate] = useState(() => daysFromNow(30));
  return (
    <form onSubmit={submit} noValidate>
      <div className="mb-4 empty:hidden">
        <FormError error={action.error} />
      </div>
      <LineItemEditor lines={lines} errors={fields} />
      <Panel className="mt-4 grid gap-4 p-4 sm:grid-cols-[12rem_1fr]">
        <Field label="Valid until" name="validUntil" type="date" defaultValue={quotation?.validUntil ?? defaultDate} error={fields.validUntil} />
        <Field as="textarea" rows={3} label="Notes" name="notes" defaultValue={quotation?.notes} placeholder="Payment terms, delivery time" error={fields.notes} />
      </Panel>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" busy={action.busy}>
          Save draft
        </Button>
      </div>
    </form>
  );
}

export function NewQuotation() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const dealId = params.get('deal');
  const deal = useResource(dealId ? `/crm/deals/${dealId}` : null);
  if (!dealId) return <Empty title="Choose a deal first">Open a deal and select New quotation.</Empty>;
  return (
    <>
      <BackLink to={`/app/crm/deals/${dealId}`}>Back to deal</BackLink>
      <Resource of={deal}>
        {({ deal: { title, currency } }) => (
          <>
            <PageHeader title="New quotation" description={`For ${title}`} />
            <QuotationForm
              dealId={dealId}
              currency={currency}
              onCancel={() => navigate(`/app/crm/deals/${dealId}`)}
              onDone={(q) => navigate(`/app/crm/quotations/${q.id}`, { replace: true })}
            />
          </>
        )}
      </Resource>
    </>
  );
}

function SendModal({ quotation, onClose, onDone }) {
  const [email, setEmail] = useState(true);
  return (
    <FormModal
      title={`Send ${quotation.number}`}
      submitLabel={email ? 'Send email' : 'Mark as sent'}
      onClose={onClose}
      onSubmit={(values) => api.post(`/crm/quotations/${quotation.id}/send`, { email: email ? values.email : null })}
      onDone={onDone}
    >
      {(errors) => (
        <>
          {quotation.status === 'draft' && <p className="text-sm text-muted">Once sent, this quotation can no longer be edited. Changes need a revision.</p>}
          {quotation.status === 'draft' && (
            <Field as="select" label="Delivery" value={email ? 'email' : 'self'} onChange={(e) => setEmail(e.target.value === 'email')}>
              <option value="email">Email the PDF to the customer</option>
              <option value="self">I will deliver it myself</option>
            </Field>
          )}
          {email && <Field label="Email" name="email" type="email" defaultValue={quotation.recipientEmail} error={errors.email && 'Enter a valid email address'} />}
        </>
      )}
    </FormModal>
  );
}

export function QuotationDetail({ id }) {
  const can = useCan();
  const navigate = useNavigate();
  const resource = useResource(`/crm/quotations/${id}`);
  const action = useAction();
  const [mode, setMode] = useState(null);
  const [notice, setNotice] = useState(null);

  const close = () => {
    setMode(null);
    action.clear();
  };
  const refresh = (message = null) => {
    close();
    setNotice(message);
    resource.reload();
  };
  const decide = async (status) => {
    if ((await action.run(() => api.post(`/crm/quotations/${id}/decision`, { status }))).ok) refresh();
  };
  const revise = async () => {
    const { ok, result } = await action.run(() => api.post(`/crm/quotations/${id}/revise`));
    if (ok) navigate(`/app/crm/quotations/${result.data.quotation.id}`);
  };
  const sent = ({ emailed }) => {
    if (emailed === false) refresh({ tone: 'error', text: 'The quotation is marked as sent, but the email could not be delivered. Try again, or download the PDF and send it yourself.' });
    else refresh({ tone: 'info', text: emailed ? 'Quotation emailed.' : 'Quotation marked as sent.' });
  };

  return (
    <>
      <BackLink to="/app/crm/quotations">Quotations</BackLink>
      <Resource of={resource}>
        {({ quotation: q }) => {
          const active = can('crm.write') && q.deal && isOpen(q.deal.stage);
          if (mode === 'edit') {
            return (
              <>
                <PageHeader title={`Edit ${q.number}`} />
                <QuotationForm quotation={q} currency={q.currency} onCancel={close} onDone={() => refresh()} />
              </>
            );
          }
          return (
            <>
              <PageHeader
                title={q.number}
                description={
                  <>
                    For {q.recipient}, <RecordLink to={`/app/crm/deals/${q.deal.id}`}>{q.deal.title}</RecordLink>
                  </>
                }
              >
                <div className="flex flex-wrap gap-2">
                  {active && q.status === 'draft' && (
                    <Button variant="ghost" onClick={() => setMode('delete')}>
                      Delete
                    </Button>
                  )}
                  <Button variant="secondary" disabled={action.busy} onClick={() => action.run(() => downloadPdf(`/crm/quotations/${id}/pdf`, q.number))}>
                    <Download aria-hidden className="size-4" />
                    PDF
                  </Button>
                  {active && q.status === 'draft' && (
                    <>
                      <Button variant="secondary" onClick={() => setMode('edit')}>
                        Edit
                      </Button>
                      <Button onClick={() => setMode('send')}>Send</Button>
                    </>
                  )}
                  {active && q.status !== 'draft' && (
                    <Button variant="secondary" disabled={action.busy} onClick={revise}>
                      Revise
                    </Button>
                  )}
                  {active && q.status === 'sent' && (
                    <>
                      {!q.expired && (
                        <Button variant="secondary" onClick={() => setMode('send')}>
                          Email again
                        </Button>
                      )}
                      <Button variant="secondary" disabled={action.busy} onClick={() => decide('rejected')}>
                        Mark rejected
                      </Button>
                      <Button disabled={action.busy} onClick={() => decide('accepted')}>
                        Mark accepted
                      </Button>
                    </>
                  )}
                </div>
              </PageHeader>
              <div className="mb-4 space-y-3 empty:hidden">
                {!mode && <FormError error={action.error} />}
                <Alert tone={notice?.tone}>{notice?.text}</Alert>
                {active && q.status === 'accepted' && (
                  <Alert tone="info">
                    Accepted, and the deal value was updated. <RecordLink to={`/app/crm/deals/${q.deal.id}`}>Open the deal to mark it as won</RecordLink>
                  </Alert>
                )}
              </div>
              <Panel>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line p-4 text-sm">
                  <QuotationBadge quotation={q} />
                  {q.issuedOn && <span className="text-muted">Issued {formatDate(q.issuedOn, 'UTC')}</span>}
                  <span className="text-muted">Valid until {formatDate(q.validUntil, 'UTC')}</span>
                </div>
                <LineItemTable items={q.items} currency={q.currency} />
                <div className="border-t border-line p-4">
                  <Totals {...q} />
                </div>
                {q.notes && <p className="border-t border-line p-4 text-sm break-words whitespace-pre-line">{q.notes}</p>}
              </Panel>
              {mode === 'send' && <SendModal quotation={q} onClose={close} onDone={sent} />}
              {mode === 'delete' && (
                <ConfirmModal
                  title={`Delete ${q.number}?`}
                  confirmLabel="Delete draft"
                  action={action}
                  onClose={close}
                  onConfirm={async () => {
                    if ((await action.run(() => api.delete(`/crm/quotations/${id}`))).ok) navigate(`/app/crm/deals/${q.deal.id}`, { replace: true });
                  }}
                >
                  This cannot be undone.
                </ConfirmModal>
              )}
            </>
          );
        }}
      </Resource>
    </>
  );
}
