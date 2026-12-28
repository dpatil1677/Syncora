import { Download } from 'lucide-react';
import { useState } from 'react';
import { downloadPdf } from '../../components/line-items.jsx';
import { Options } from '../../components/records.jsx';
import { Alert, Button, ConfirmModal, Details, Field, FormModal, Panel } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useAction, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { useCan, useSession } from '../../lib/store.js';
import { Choices, withCurrent } from './Employees.jsx';
import { PayLineEditor, usePayLines } from './pay.jsx';
import { StateBadge } from './recruiting.jsx';
import { EMPLOYMENT_TYPES, formatDay } from './shared.jsx';

/** Creates an offer, prefilled from the previous one or the job, or edits a draft. */
export function OfferModal({ candidate, offer, onClose, onDone }) {
  const can = useCan();
  const { currency } = useSession().organization.settings;
  const from = offer ?? candidate.offers[0];
  const departments = withCurrent(useResource(can('departments.read') ? '/departments' : null).data?.items ?? [], from?.department);
  const earnings = usePayLines(from?.currency === currency ? from.earnings : [{ name: 'Basic', amount: null }], offer?.currency ?? currency);
  const save = (values) => {
    const body = { ...values, departmentId: values.departmentId || null, earnings: earnings.values };
    return offer ? api.put(`/hr/offers/${offer.id}`, body) : api.post('/hr/offers', { ...body, candidateId: candidate.id });
  };
  return (
    <FormModal title={offer ? `Edit offer ${offer.number}` : `Offer for ${candidate.name}`} submitLabel={offer ? 'Save draft' : 'Create draft'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Job title" name="designation" defaultValue={from?.designation ?? candidate.job.title} error={errors.designation} />
            <Field as="select" label="Employment" name="employmentType" defaultValue={from?.employmentType ?? candidate.job.employmentType}>
              <Options of={EMPLOYMENT_TYPES} />
            </Field>
            <Field key={departments.length} as="select" label="Department" name="departmentId" defaultValue={(from ? from.department?.id : candidate.job.departmentId) ?? ''}>
              <option value="">No department</option>
              <Choices items={departments} />
            </Field>
            <Field label="Reply by" name="replyBy" type="date" defaultValue={offer?.replyBy} error={errors.replyBy} />
            <Field label="First working day" name="joinsOn" type="date" defaultValue={offer?.joinsOn} error={errors.joinsOn} />
          </div>
          <PayLineEditor title="Monthly pay before deductions" addLabel="Add line" lines={earnings} error={errors.earnings} errorAt={(i, f) => errors[`earnings.${i}.${f}`]} />
          <Field as="textarea" rows={4} label="Terms" name="terms" defaultValue={from?.terms} hint="Printed on the letter, for example probation and notice period." error={errors.terms} />
        </>
      )}
    </FormModal>
  );
}

function SendModal({ offer, candidate, onClose, onDone }) {
  const again = offer.status === 'sent';
  const [byEmail, setByEmail] = useState(true);
  return (
    <FormModal
      title={again ? `Email offer ${offer.number} again?` : `Issue offer ${offer.number}?`}
      submitLabel={again ? 'Send email' : 'Issue offer'}
      onClose={onClose}
      onSubmit={({ email }) => api.post(`/hr/offers/${offer.id}/send`, { email: again || byEmail ? email : null })}
      onDone={onDone}
    >
      {(errors) => (
        <>
          {!again && (
            <>
              <p className="text-sm text-muted">The letter cannot change after this. Check it in the PDF first.</p>
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" checked={byEmail} onChange={(e) => setByEmail(e.target.checked)} />
                Email the letter to the candidate
              </label>
            </>
          )}
          {(again || byEmail) && <Field label="Email" name="email" type="email" defaultValue={candidate.email} error={errors.email} />}
        </>
      )}
    </FormModal>
  );
}

const ANSWERS = {
  declined: { title: 'Record that they declined?', submitLabel: 'Record as declined', label: 'Reason (optional)' },
  withdrawn: { title: 'Withdraw this offer?', submitLabel: 'Withdraw offer', label: 'Reason' },
};

/** One offer with everything that can be done to it. */
export function OfferPanel({ offer, candidate, onChange }) {
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = (data) => {
    close();
    if (data?.emailed === false) setNotice('The offer was issued, but the email could not be delivered. Download the PDF and send it yourself.');
    else setNotice(data?.emailed ? 'Email sent.' : '');
    onChange();
  };
  const decide = (status, note) => api.post(`/hr/offers/${offer.id}/decision`, { status, note });
  const { status } = offer;
  const final = candidate.stage === 'hired';
  const form = ANSWERS[dialog];
  return (
    <Panel className="mb-4 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-semibold">
          {offer.number} <StateBadge of="offer" value={status} />
        </h3>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={action.busy} onClick={() => action.run(() => downloadPdf(`/hr/offers/${offer.id}/pdf`, `Offer-${offer.number}`))}>
            <Download aria-hidden className="size-4" />
            PDF
          </Button>
          {status === 'draft' && (
            <>
              <Button variant="ghost" onClick={() => setDialog('delete')}>
                Delete draft
              </Button>
              <Button variant="secondary" onClick={() => setDialog('edit')}>
                Edit draft
              </Button>
              <Button onClick={() => setDialog('send')}>Issue offer</Button>
            </>
          )}
          {!final && (status === 'sent' || status === 'accepted') && (
            <Button variant="ghost" onClick={() => setDialog('withdrawn')}>
              Withdraw offer
            </Button>
          )}
          {status === 'sent' && (
            <>
              {!offer.expired && (
                <Button variant="ghost" onClick={() => setDialog('send')}>
                  Email again
                </Button>
              )}
              <Button variant="secondary" onClick={() => setDialog('declined')}>
                Declined
              </Button>
              <Button
                busy={action.busy}
                onClick={async () => {
                  if ((await action.run(() => decide('accepted'))).ok) done();
                }}
              >
                Accepted
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="mb-4 space-y-2 empty:hidden">
        {!dialog && action.error && <Alert>{action.error.message}</Alert>}
        {notice && <Alert tone="info">{notice}</Alert>}
        {offer.expired && <Alert>The reply date has passed. Record their answer, or withdraw this offer.</Alert>}
      </div>
      <Details
        items={[
          ['Job title', offer.designation],
          ['Department', offer.department?.name],
          ['Employment', EMPLOYMENT_TYPES[offer.employmentType]],
          ['First working day', formatDay(offer.joinsOn)],
          ['Reply by', formatDay(offer.replyBy)],
          ['Issued on', offer.issuedOn && formatDay(offer.issuedOn)],
          ['Monthly pay', formatMoney(offer.earnings.reduce((sum, l) => sum + l.amount, 0), offer.currency)],
          ['Reason', offer.note],
        ]}
      />
      {dialog === 'edit' && <OfferModal candidate={candidate} offer={offer} onClose={close} onDone={() => done()} />}
      {dialog === 'send' && <SendModal offer={offer} candidate={candidate} onClose={close} onDone={done} />}
      {form && (
        <FormModal title={form.title} submitLabel={form.submitLabel} onClose={close} onSubmit={({ note }) => decide(dialog, note)} onDone={() => done()}>
          {(errors) => <Field label={form.label} name="note" error={errors.note} />}
        </FormModal>
      )}
      {dialog === 'delete' && (
        <ConfirmModal
          title={`Delete draft ${offer.number}?`}
          confirmLabel="Delete draft"
          action={action}
          onClose={close}
          onConfirm={async () => {
            if ((await action.run(() => api.delete(`/hr/offers/${offer.id}`))).ok) done();
          }}
        >
          The candidate has not seen it. This cannot be undone.
        </ConfirmModal>
      )}
    </Panel>
  );
}
