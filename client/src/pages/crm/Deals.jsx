import clsx from 'clsx';
import { CalendarClock, CircleAlert, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ExportButton } from '../../components/ExportButton.jsx';
import { Button, Field, FormError, FormModal, PageHeader, Resource } from '../../components/ui.jsx';
import { api, editing } from '../../lib/api.js';
import { formatDate, query, useAction, useResource } from '../../lib/hooks.js';
import { formatMoney, toInput, toMinor } from '../../lib/money.js';
import { useCan, useSession } from '../../lib/store.js';
import { CustomerPicker, FilterSelect, isOpen, OwnerField, ownerOf, STAGES, useOwners } from './shared.jsx';

/** Adds a deal for a customer, or edits an open deal. */
export function DealModal({ deal, customer, onClose, onDone }) {
  const { organization } = useSession();
  const currency = deal?.currency ?? organization.settings.currency;
  const save = ({ title, amount, expectedCloseDate, probability, ownerId, customerId }) => {
    const body = { title, amount: toMinor(amount, currency), expectedCloseDate: expectedCloseDate || null, ...ownerOf({ ownerId }) };
    return deal
      ? api.put(`/crm/deals/${deal.id}`, { ...body, probability: probability === '' ? null : Number(probability) }, editing(deal))
      : api.post('/crm/deals', { ...body, customerId: customer?.id ?? customerId });
  };
  return (
    <FormModal title={deal ? 'Edit deal' : 'Add deal'} submitLabel={deal ? 'Save changes' : 'Add deal'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          {!deal && !customer && <CustomerPicker error={errors.customerId && 'Choose a customer'} />}
          <Field label="Title" name="title" defaultValue={deal?.title} error={errors.title} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Value (${currency})`} name="amount" inputMode="decimal" defaultValue={toInput(deal?.amount, currency)} error={errors.amount && 'Enter a valid amount'} />
            <Field label="Expected close" name="expectedCloseDate" type="date" defaultValue={deal?.expectedCloseDate ?? ''} error={errors.expectedCloseDate} />
            {deal && <Field label="Chance of winning (%)" name="probability" inputMode="numeric" defaultValue={deal.probability} error={errors.probability && 'Enter 0 to 100'} />}
            <OwnerField current={deal?.owner} error={errors.ownerId} />
          </div>
        </>
      )}
    </FormModal>
  );
}

/** Confirms a win, choosing the customer when there is none yet, or records why a deal was lost. */
export function OutcomeModal({ deal, stage, onClose, onDone }) {
  const save = (values) =>
    api.patch(`/crm/deals/${deal.id}/stage`, stage === 'won' ? { stage, customerId: values.customerId || null } : { stage, lostReason: values.lostReason });
  const name = deal.lead?.company || deal.lead?.name;
  return (
    <FormModal title={stage === 'won' ? `Mark ${deal.title} as won` : `Mark ${deal.title} as lost`} submitLabel={stage === 'won' ? 'Mark as won' : 'Mark as lost'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => {
        if (stage === 'lost') return <Field as="textarea" rows={3} label="Reason" name="lostReason" error={errors.lostReason} />;
        if (deal.customer) return <p className="text-sm text-muted">The deal is recorded for {deal.customer.name}.</p>;
        return (
          <>
            <p className="text-sm text-muted">{name} becomes a customer. If you already have them, choose the existing record instead.</p>
            <CustomerPicker emptyLabel={`Create new: ${name}`} error={errors.customerId} />
          </>
        );
      }}
    </FormModal>
  );
}

/** What happens next on an open deal, or that nothing is planned. */
function CardStep({ step }) {
  const Icon = step && !step.overdue ? CalendarClock : CircleAlert;
  return (
    <p className={clsx('mt-2.5 flex items-start gap-1.5 border-t border-line pt-2.5 text-xs', step ? step.overdue && 'text-danger' : 'text-warn')}>
      <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
      {step ? (
        <span className="min-w-0">
          <span className="line-clamp-2 font-medium wrap-break-word">{step.subject}</span>
          <span className={clsx(!step.overdue && 'text-muted')}>
            {step.overdue && 'Overdue: '}
            {formatDate(step.dueAt)}
          </span>
        </span>
      ) : (
        'No next step'
      )}
    </p>
  );
}

function DealCard({ deal, draggable, onDragStart, onDragEnd }) {
  return (
    <li
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={clsx('rounded-xl border border-line bg-white p-3.5 text-sm shadow-card transition duration-150 hover:border-accent hover:shadow-raised', draggable && 'cursor-grab hover:-translate-y-0.5 active:cursor-grabbing')}
    >
      <Link to={`/app/crm/deals/${deal.id}`} draggable={false} className="font-medium hover:underline">
        {deal.title}
      </Link>
      <p className="truncate text-muted">{deal.customer?.name ?? (deal.lead?.company || deal.lead?.name)}</p>
      <p className="mt-2 font-semibold tabular-nums">{formatMoney(deal.amount, deal.currency)}</p>
      <p className="mt-1 text-xs text-muted">
        {[isOpen(deal.stage) && `${deal.probability}%`, deal.expectedCloseDate && isOpen(deal.stage) && !deal.closeOverdue && `closes ${formatDate(deal.expectedCloseDate, 'UTC')}`, deal.owner?.name].filter(Boolean).join(', ')}
      </p>
      {deal.closeOverdue && <p className="mt-1 text-xs font-medium text-danger">Should have closed {formatDate(deal.expectedCloseDate, 'UTC')}</p>}
      {isOpen(deal.stage) && <CardStep step={deal.nextStep} />}
    </li>
  );
}

export default function Deals() {
  const can = useCan();
  const navigate = useNavigate();
  const owners = useOwners();
  const [ownerId, setOwnerId] = useState('');
  const pipeline = useResource(`/crm/deals?${query({ ownerId })}`);
  const move = useAction();
  const [dragged, setDragged] = useState(null);
  const [over, setOver] = useState(null);
  const [dialog, setDialog] = useState(null);
  const writable = can('crm.write');

  // A closed deal can only go back to an open stage.
  const accepts = (stage) => dragged && dragged.stage !== stage && (isOpen(dragged.stage) || isOpen(stage));
  const drop = async (stage) => {
    const deal = dragged;
    setDragged(null);
    setOver(null);
    if (!isOpen(stage)) setDialog({ deal, stage });
    else if ((await move.run(() => api.patch(`/crm/deals/${deal.id}/stage`, { stage }))).ok) pipeline.reload();
  };

  return (
    <>
      <PageHeader title="Deals" description={writable ? 'Drag a deal to change its stage, or open it.' : undefined}>
        <div className="flex flex-wrap gap-3">
          {owners.length > 0 && (
            <FilterSelect label="Owner" value={ownerId} onChange={setOwnerId}>
              <option value="">Everyone’s deals</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </FilterSelect>
          )}
          <ExportButton path="/crm/deals" filters={{ ownerId }} name="deals" />
          {writable && (
            <Button onClick={() => setDialog({ add: true })}>
              <Plus aria-hidden className="size-4" />
              Add deal
            </Button>
          )}
        </div>
      </PageHeader>
      <div className="mb-4 empty:hidden">
        <FormError error={move.error} />
      </div>
      <Resource of={pipeline}>
        {({ stages }) => (
          <div className="relative -mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
            <div className="grid min-w-[60rem] grid-cols-5 gap-3">
              {stages.map(({ stage, count, totals, items }) => (
                <section
                  key={stage}
                  aria-label={STAGES[stage]}
                  onDragOver={(e) => {
                    if (!accepts(stage)) return;
                    e.preventDefault();
                    setOver(stage);
                  }}
                  onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (accepts(stage)) drop(stage);
                  }}
                  className={clsx('min-h-72 rounded-2xl p-2.5 transition-colors', over === stage ? 'bg-accent-soft outline-2 outline-accent' : 'bg-line/55')}
                >
                  <h2 className="flex justify-between px-1 text-sm font-semibold">
                    {STAGES[stage]}
                    <span className="grid h-6 min-w-6 place-items-center rounded-full bg-white px-1.5 text-xs text-muted">{count}</span>
                  </h2>
                  <p className="mb-2.5 min-h-5 px-1 text-sm text-muted tabular-nums">{totals.map((t) => formatMoney(t.amount, t.currency)).join(', ')}</p>
                  <ul className="space-y-2">
                    {items.map((deal) => (
                      <DealCard
                        key={deal.id}
                        deal={deal}
                        draggable={writable}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', deal.title);
                          setDragged(deal);
                        }}
                        onDragEnd={() => {
                          setDragged(null);
                          setOver(null);
                        }}
                      />
                    ))}
                  </ul>
                  {count > items.length && <p className="mt-2 px-1 text-xs text-muted">Showing the latest {items.length}.</p>}
                </section>
              ))}
            </div>
          </div>
        )}
      </Resource>
      {dialog?.add && <DealModal onClose={() => setDialog(null)} onDone={({ deal }) => navigate(`/app/crm/deals/${deal.id}`)} />}
      {dialog?.deal && (
        <OutcomeModal
          {...dialog}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            pipeline.reload();
          }}
        />
      )}
    </>
  );
}
