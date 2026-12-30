import clsx from 'clsx';
import { Check, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, buttonClass, Details, Empty, FormError, PageHeader, Panel, Resource, Section } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, useAction, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { useCan } from '../../lib/store.js';
import { ProjectBadge } from '../erp/shared.jsx';
import { ActivityModal, ActivityPanel, TYPES } from './ActivityList.jsx';
import { DealModal, OutcomeModal } from './Deals.jsx';
import { QuotationTable } from './Quotations.jsx';
import { BackLink, isOpen, RecordLink, STAGES } from './shared.jsx';

/** Where the deal stands. Each other stage is a button for people who can move it. */
function StageBar({ stage, disabled, onChange }) {
  const steps = ['qualification', 'proposal', 'negotiation', stage === 'lost' ? 'lost' : 'won'];
  const at = steps.indexOf(stage);
  return (
    <ol aria-label="Stage" className="mb-4 grid grid-cols-4 gap-1.5">
      {steps.map((step, i) => {
        const current = i === at;
        const passed = i < at && stage !== 'lost';
        const className = clsx(
          'flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border px-1 text-center text-xs font-semibold sm:text-sm',
          current && (stage === 'lost' ? 'border-danger bg-danger text-white' : 'border-accent bg-accent text-white'),
          passed && 'border-accent-soft bg-accent-soft text-accent-dark',
          !current && !passed && 'border-line bg-white text-muted',
        );
        const label = (
          <>
            {(passed || (current && stage === 'won')) && <Check aria-hidden className="hidden size-4 shrink-0 sm:block" />}
            {STAGES[step]}
          </>
        );
        return (
          <li key={step} aria-current={current ? 'step' : undefined}>
            {onChange && !current ? (
              <button type="button" disabled={disabled} aria-label={`Move to ${STAGES[step]}`} onClick={() => onChange(step)} className={clsx(className, 'transition hover:border-accent hover:text-accent-dark')}>
                {label}
              </button>
            ) : (
              <span className={className}>{label}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function NextStep({ step, writable, onPlan, onDone }) {
  const action = useAction();
  const complete = async () => {
    if ((await action.run(() => api.patch(`/crm/activities/${step.id}/completion`, { completed: true }))).ok) onDone();
  };
  return (
    <Panel className={clsx('mb-4 p-5', step?.overdue && 'border-danger/40')}>
      <FormError error={action.error} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-sm">
          <h2 className="text-muted">Next step</h2>
          {step ? (
            <>
              <p className="mt-0.5 text-base font-semibold wrap-break-word">{step.subject}</p>
              <p className={step.overdue ? 'font-semibold text-danger' : 'text-muted'}>
                {step.overdue ? 'Overdue: ' : `${TYPES[step.type]}, `}
                {formatDate(step.dueAt, undefined, true)}
              </p>
            </>
          ) : (
            <p className="mt-0.5 font-medium text-warn">Nothing is planned for this deal.</p>
          )}
        </div>
        {writable &&
          (step ? (
            <Button variant="secondary" busy={action.busy} onClick={complete}>
              <Check aria-hidden className="size-4" />
              Mark as done
            </Button>
          ) : (
            <Button onClick={onPlan}>
              <Plus aria-hidden className="size-4" />
              Plan next step
            </Button>
          ))}
      </div>
    </Panel>
  );
}

export default function DealDetail({ id }) {
  const can = useCan();
  const resource = useResource(`/crm/deals/${id}`);
  const quotations = useResource(`/crm/quotations?dealId=${id}&limit=100`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const [revision, setRevision] = useState(0);
  const writable = can('crm.write');
  const done = () => {
    setDialog(null);
    resource.reload();
  };
  const stepChanged = () => {
    done();
    setRevision((r) => r + 1);
  };
  const changeStage = async (stage) => {
    if (!isOpen(stage)) setDialog(stage);
    else if ((await action.run(() => api.patch(`/crm/deals/${id}/stage`, { stage }))).ok) resource.reload();
  };
  const accepted = quotations.data?.items.some((q) => q.status === 'accepted');
  return (
    <>
      <BackLink to="/app/crm/deals">Deals</BackLink>
      <Resource of={resource}>
        {({ deal, project }) => {
          const open = isOpen(deal.stage);
          return (
            <>
              <PageHeader title={deal.title} description={formatMoney(deal.amount, deal.currency)}>
                {writable && (
                  <div className="flex flex-wrap gap-2">
                    {open ? (
                      <>
                        <Button variant="secondary" onClick={() => setDialog('edit')}>
                          Edit
                        </Button>
                        <Button variant="secondary" onClick={() => setDialog('lost')}>
                          Mark as lost
                        </Button>
                      </>
                    ) : (
                      !project && (
                        <Button variant="secondary" busy={action.busy} onClick={() => changeStage('negotiation')}>
                          Reopen deal
                        </Button>
                      )
                    )}
                    {deal.stage === 'won' && !project && can('erp.projects') && (
                      <Link to={`/app/erp/projects?deal=${id}`} className={buttonClass()}>
                        Start project
                      </Link>
                    )}
                  </div>
                )}
              </PageHeader>
              <StageBar stage={deal.stage} disabled={action.busy} onChange={writable && open ? changeStage : undefined} />
              <div className="mb-4 space-y-3 empty:hidden">
                <FormError error={action.error} />
                {open && accepted && (
                  <Alert tone="info">
                    <span className="flex flex-wrap items-center justify-between gap-3">
                      The customer accepted a quotation.
                      {writable && <Button onClick={() => setDialog('won')}>Mark as won</Button>}
                    </span>
                  </Alert>
                )}
                {deal.closeOverdue && (
                  <Alert>
                    <span className="flex flex-wrap items-center justify-between gap-3">
                      This deal should have closed on {formatDate(deal.expectedCloseDate, 'UTC')}.
                      {writable && (
                        <Button variant="secondary" onClick={() => setDialog('edit')}>
                          Change the date
                        </Button>
                      )}
                    </span>
                  </Alert>
                )}
              </div>
              {open && <NextStep step={deal.nextStep} writable={writable} onPlan={() => setDialog('plan')} onDone={stepChanged} />}
              <Panel className="p-5">
                <Details
                  items={[
                    ['Owner', deal.owner?.name],
                    ['Customer', deal.customer && <RecordLink key="c" to={`/app/crm/customers/${deal.customer.id}`}>{deal.customer.name}</RecordLink>],
                    ['Lead', deal.lead && <RecordLink key="l" to={`/app/crm/leads/${deal.lead.id}`}>{deal.lead.name}</RecordLink>],
                    [
                      'Project',
                      project && (
                        <span key="p" className="flex flex-wrap items-center gap-2">
                          {project.canOpen ? <RecordLink to={`/app/erp/projects/${project.id}`}>{project.name}</RecordLink> : project.name}
                          <ProjectBadge status={project.status} />
                        </span>
                      ),
                    ],
                    ['Chance of winning', open ? `${deal.probability}%` : ''],
                    ['Expected close', open && deal.expectedCloseDate ? formatDate(deal.expectedCloseDate, 'UTC') : ''],
                    ['Closed', deal.closedAt && formatDate(deal.closedAt)],
                    ['Reason lost', deal.lostReason],
                  ]}
                />
              </Panel>
              <Section
                title="Quotations"
                action={
                  writable &&
                  open && (
                    <Link to={`/app/crm/quotations/new?deal=${id}`} className={buttonClass('secondary')}>
                      <Plus aria-hidden className="size-4" />
                      New quotation
                    </Link>
                  )
                }
              >
                <Panel>
                  <Resource of={quotations}>{({ items }) => (items.length === 0 ? <Empty title="No quotations yet" /> : <QuotationTable items={items} />)}</Resource>
                </Panel>
              </Section>
              <ActivityPanel target={{ dealId: id }} revision={revision} onChange={resource.reload} />
              {dialog === 'plan' && <ActivityModal planning target={{ dealId: id }} onClose={() => setDialog(null)} onDone={stepChanged} />}
              {dialog === 'edit' && <DealModal deal={deal} onClose={() => setDialog(null)} onDone={done} />}
              {(dialog === 'won' || dialog === 'lost') && <OutcomeModal deal={deal} stage={dialog} onClose={() => setDialog(null)} onDone={done} />}
            </>
          );
        }}
      </Resource>
    </>
  );
}
