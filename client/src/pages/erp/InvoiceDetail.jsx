import { Download } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { daysFromNow, downloadPdf, LineItemEditor, LineItemTable, Totals, useLineItems } from '../../components/line-items.jsx';
import { BackLink, Options, RecordLink } from '../../components/records.jsx';
import { Alert, Badge, Button, Cell, ConfirmModal, Empty, Field, FormError, FormModal, PageHeader, Panel, Resource, Section, Table } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { formatDate, formValues, useAction, useResource } from '../../lib/hooks.js';
import { formatMoney, toInput, toMinor } from '../../lib/money.js';
import { useSession } from '../../lib/store.js';
import { InvoiceBadge, PAYMENT_METHODS } from './shared.jsx';

const milestoneItems = (m) => [{ description: m.name, quantity: 1, unitPrice: m.amount }];

/** Creates a draft for a project, or edits one. `source` holds what a new one can be filled from. */
function InvoiceForm({ invoice, source, projectId, milestoneId: initialMilestone, currency, onDone, onCancel }) {
  const action = useAction();
  const { quotation, milestones = [] } = source ?? {};
  const preset = milestones.find((m) => m.id === initialMilestone);
  const [from, setFrom] = useState(preset?.id ?? '');
  const lines = useLineItems(invoice?.items ?? (preset && milestoneItems(preset)), currency);
  const [defaultDate] = useState(() => daysFromNow(15));
  const milestone = milestones.find((m) => m.id === from);

  const fillFrom = (value) => {
    setFrom(value);
    if (value === 'quotation') lines.fill(quotation.items);
    else lines.fill(value ? milestoneItems(milestones.find((m) => m.id === value)) : []);
  };
  const submit = async (event) => {
    const { dueDate, notes } = formValues(event);
    const body = { items: lines.items, dueDate, notes };
    const { ok, result } = await action.run(() =>
      invoice ? api.put(`/erp/invoices/${invoice.id}`, body, editing(invoice)) : api.post('/erp/invoices', { ...body, projectId, milestoneId: milestone?.id ?? null }),
    );
    if (ok) onDone(result.data.invoice);
  };
  return (
    <form onSubmit={submit} noValidate>
      <div className="mb-4 empty:hidden">
        <FormError error={action.error} />
      </div>
      {!invoice && (quotation || milestones.length > 0) && (
        <Panel className="mb-4 p-4">
          <Field as="select" label="Fill from" value={from} onChange={(e) => fillFrom(e.target.value)} hint={milestone && 'This invoice will be linked to the milestone.'} className="max-w-md">
            <option value="">Start empty</option>
            {quotation && <option value="quotation">Accepted quotation {quotation.number}</option>}
            {milestones.map((m) => (
              <option key={m.id} value={m.id}>
                Milestone: {m.name} ({formatMoney(m.amount, currency)})
              </option>
            ))}
          </Field>
        </Panel>
      )}
      <LineItemEditor lines={lines} errors={action.fields} />
      <Panel className="mt-4 grid gap-4 p-4 sm:grid-cols-[12rem_1fr]">
        <Field label="Due date" name="dueDate" type="date" defaultValue={invoice?.dueDate ?? defaultDate} error={action.fields.dueDate} />
        <Field as="textarea" rows={3} label="Notes" name="notes" defaultValue={invoice?.notes} placeholder="Bank details, payment terms" error={action.fields.notes} />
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

export function NewInvoice() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const projectId = params.get('project');
  const source = useResource(projectId ? `/erp/projects/${projectId}/billing` : null);
  if (!projectId) return <Empty title="Choose a project first">Open a project and select New invoice.</Empty>;
  return (
    <>
      <BackLink to={`/app/erp/projects/${projectId}`}>Back to project</BackLink>
      <Resource of={source}>
        {(data) => (
          <>
            <PageHeader title="New invoice" description={`For ${data.project.customer.name}, ${data.project.name}`} />
            <InvoiceForm
              source={data}
              projectId={projectId}
              milestoneId={params.get('milestone')}
              currency={data.project.currency}
              onCancel={() => navigate(`/app/erp/projects/${projectId}`)}
              onDone={(i) => navigate(`/app/erp/invoices/${i.id}`, { replace: true })}
            />
          </>
        )}
      </Resource>
    </>
  );
}

function IssueModal({ invoice, onClose, onDone }) {
  const draft = invoice.state === 'draft';
  const [email, setEmail] = useState(true);
  return (
    <FormModal
      title={draft ? 'Issue invoice' : `Email ${invoice.number}`}
      submitLabel={email ? (draft ? 'Issue and send' : 'Send email') : 'Issue invoice'}
      onClose={onClose}
      onSubmit={(values) => api.post(`/erp/invoices/${invoice.id}/issue`, { email: email ? values.email : null })}
      onDone={onDone}
    >
      {(errors) => (
        <>
          {draft && (
            <>
              <p className="text-sm text-muted">Issuing gives the invoice its number and makes the amount payable. It can then no longer be edited, only voided.</p>
              <Field as="select" label="Delivery" value={email ? 'email' : 'self'} onChange={(e) => setEmail(e.target.value === 'email')}>
                <option value="email">Email the PDF to the customer</option>
                <option value="self">I will deliver it myself</option>
              </Field>
            </>
          )}
          {email && <Field label="Email" name="email" type="email" defaultValue={invoice.recipientEmail} error={errors.email && 'Enter a valid email address'} />}
        </>
      )}
    </FormModal>
  );
}

function PaymentModal({ invoice, onClose, onDone }) {
  const { organization } = useSession();
  // Stays the same while this form is open, so sending it twice records one payment.
  const [requestKey] = useState(() => crypto.randomUUID());
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: organization.settings.timezone }).format(new Date());
  return (
    <FormModal
      title="Record payment"
      submitLabel="Record payment"
      onClose={onClose}
      onSubmit={(values) => api.post(`/erp/invoices/${invoice.id}/payments`, { ...values, requestKey, amount: toMinor(values.amount, invoice.currency) })}
      onDone={onDone}
    >
      {(errors) => (
        <>
          <Field label={`Amount received (${invoice.currency})`} name="amount" inputMode="decimal" defaultValue={toInput(invoice.balance, invoice.currency)} error={errors.amount} hint={`${formatMoney(invoice.balance, invoice.currency)} is outstanding. Enter less for a part payment.`} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Received on" name="receivedOn" type="date" max={today} defaultValue={today} error={errors.receivedOn} />
            <Field as="select" label="Method" name="method">
              <Options of={PAYMENT_METHODS} />
            </Field>
          </div>
          <Field label="Reference" name="reference" placeholder="Transaction or cheque number" error={errors.reference} />
        </>
      )}
    </FormModal>
  );
}

const ReasonModal = ({ title, text, submitLabel, path, onClose, onDone }) => (
  <FormModal title={title} submitLabel={submitLabel} onClose={onClose} onSubmit={({ reason }) => api.post(path, { reason })} onDone={onDone}>
    {(errors) => (
      <>
        <p className="text-sm text-muted">{text}</p>
        <Field label="Reason" name="reason" error={errors.reason} />
      </>
    )}
  </FormModal>
);

function PaymentTable({ payments, onReverse }) {
  return (
    <Table columns={['Received', 'Amount', 'Method', 'Reference', 'Recorded by', ...(onReverse ? ['Actions'] : [])]}>
      {payments.map((p) => (
        <tr key={p.id} className="tabular-nums">
          <Cell className="whitespace-nowrap">{formatDate(p.receivedOn, 'UTC')}</Cell>
          <Cell>
            <span className={p.reversed ? 'text-muted line-through' : undefined}>{formatMoney(p.amount, p.currency)}</span>
            {p.reversed && (
              <span className="mt-1 block">
                <Badge tone="bad">Reversed</Badge> <span className="text-muted">{p.reversalReason}</span>
              </span>
            )}
          </Cell>
          <Cell>{PAYMENT_METHODS[p.method]}</Cell>
          <Cell>{p.reference}</Cell>
          <Cell>{p.recordedBy?.name}</Cell>
          {onReverse && (
            <Cell className="text-right">
              {!p.reversed && (
                <Button variant="ghost" onClick={() => onReverse(p)}>
                  Reverse
                </Button>
              )}
            </Cell>
          )}
        </tr>
      ))}
    </Table>
  );
}

export function InvoiceDetail({ id }) {
  const navigate = useNavigate();
  const resource = useResource(`/erp/invoices/${id}`);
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
  const issued = ({ emailed }) => {
    if (emailed === false) refresh({ tone: 'error', text: 'The invoice is issued, but the email could not be delivered. Try again, or download the PDF and send it yourself.' });
    else refresh({ tone: 'info', text: emailed ? 'Invoice emailed.' : 'Invoice issued.' });
  };
  return (
    <>
      <BackLink to="/app/erp/invoices">Invoices</BackLink>
      <Resource of={resource}>
        {({ invoice: i, payments }) => {
          const name = i.number ?? 'Draft invoice';
          const owed = i.balance > 0;
          if (mode === 'edit') {
            return (
              <>
                <PageHeader title="Edit draft invoice" />
                <InvoiceForm invoice={i} currency={i.currency} onCancel={close} onDone={() => refresh()} />
              </>
            );
          }
          return (
            <>
              <PageHeader
                title={name}
                description={
                  <>
                    For {i.recipient}, <RecordLink to={`/app/erp/projects/${i.project.id}`}>{i.project.name}</RecordLink>
                  </>
                }
              >
                <div className="flex flex-wrap gap-2">
                  {i.canBill && i.state === 'draft' && (
                    <Button variant="ghost" onClick={() => setMode('delete')}>
                      Delete
                    </Button>
                  )}
                  {i.canBill && owed && i.paid === 0 && (
                    <Button variant="ghost" onClick={() => setMode('void')}>
                      Void
                    </Button>
                  )}
                  <Button variant="secondary" disabled={action.busy} onClick={() => action.run(() => downloadPdf(`/erp/invoices/${id}/pdf`, name))}>
                    <Download aria-hidden className="size-4" />
                    PDF
                  </Button>
                  {i.canBill && i.state === 'draft' && (
                    <>
                      <Button variant="secondary" onClick={() => setMode('edit')}>
                        Edit
                      </Button>
                      <Button onClick={() => setMode('issue')}>Issue</Button>
                    </>
                  )}
                  {i.canBill && owed && (
                    <>
                      <Button variant="secondary" onClick={() => setMode('issue')}>
                        Email
                      </Button>
                      <Button onClick={() => setMode('pay')}>Record payment</Button>
                    </>
                  )}
                </div>
              </PageHeader>
              <div className="mb-4 space-y-3 empty:hidden">
                {!mode && <FormError error={action.error} />}
                <Alert tone={notice?.tone}>{notice?.text}</Alert>
                {i.state === 'void' && <Alert tone="info">This invoice is void and nothing is owed. Reason: {i.voidReason}</Alert>}
              </div>
              <Panel>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line p-4 text-sm text-muted">
                  <InvoiceBadge state={i.state} />
                  {i.issuedOn && <span>Issued {formatDate(i.issuedOn, 'UTC')}</span>}
                  <span>Due {formatDate(i.dueDate, 'UTC')}</span>
                  {i.milestone && <span>Milestone: {i.milestone.name}</span>}
                </div>
                <LineItemTable items={i.items} currency={i.currency} />
                <div className="border-t border-line p-4">
                  <Totals {...i}>
                    {i.number && i.state !== 'void' && (
                      <>
                        <dt className="text-muted">Paid</dt>
                        <dd className="text-right">{formatMoney(i.paid, i.currency)}</dd>
                        <dt className="font-semibold">Balance due</dt>
                        <dd className="text-right font-semibold">{formatMoney(i.balance, i.currency)}</dd>
                      </>
                    )}
                  </Totals>
                </div>
                {i.notes && <p className="border-t border-line p-4 text-sm break-words whitespace-pre-line">{i.notes}</p>}
              </Panel>
              {(i.number || payments.length > 0) && (
                <Section title="Payments">
                  <Panel>
                    {payments.length === 0 ? <Empty title="No payments yet" /> : <PaymentTable payments={payments} onReverse={i.canBill ? (payment) => setMode({ reverse: payment }) : null} />}
                  </Panel>
                </Section>
              )}
              {mode === 'issue' && <IssueModal invoice={i} onClose={close} onDone={issued} />}
              {mode === 'pay' && <PaymentModal invoice={i} onClose={close} onDone={() => refresh({ tone: 'info', text: 'Payment recorded.' })} />}
              {mode === 'void' && (
                <ReasonModal title={`Void ${i.number}?`} text="The invoice stays on record, but nothing is owed on it. This cannot be undone." submitLabel="Void invoice" path={`/erp/invoices/${id}/void`} onClose={close} onDone={() => refresh()} />
              )}
              {mode?.reverse && (
                <ReasonModal
                  title="Reverse this payment?"
                  text={`${formatMoney(mode.reverse.amount, i.currency)} will be owed again. The payment stays visible as reversed. This does not move any money.`}
                  submitLabel="Reverse payment"
                  path={`/erp/invoices/${id}/payments/${mode.reverse.id}/reverse`}
                  onClose={close}
                  onDone={() => refresh()}
                />
              )}
              {mode === 'delete' && (
                <ConfirmModal
                  title="Delete this draft?"
                  confirmLabel="Delete draft"
                  action={action}
                  onClose={close}
                  onConfirm={async () => {
                    if ((await action.run(() => api.delete(`/erp/invoices/${id}`))).ok) navigate(`/app/erp/projects/${i.project.id}`, { replace: true });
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
