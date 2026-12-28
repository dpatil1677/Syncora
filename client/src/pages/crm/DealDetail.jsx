import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, buttonClass, Details, Empty, FormError, PageHeader, Panel, Resource, Section } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, useAction, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { useCan } from '../../lib/store.js';
import { ProjectBadge } from '../erp/shared.jsx';
import { ActivityPanel } from './ActivityList.jsx';
import { DealModal, OutcomeModal } from './Deals.jsx';
import { QuotationTable } from './Quotations.jsx';
import { BackLink, FilterSelect, isOpen, RecordLink, STAGES, StatusBadge } from './shared.jsx';

export default function DealDetail({ id }) {
  const can = useCan();
  const resource = useResource(`/crm/deals/${id}`);
  const quotations = useResource(`/crm/quotations?dealId=${id}&limit=100`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const writable = can('crm.write');
  const done = () => {
    setDialog(null);
    resource.reload();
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
                        <FilterSelect label="Stage" value={deal.stage} onChange={changeStage}>
                          {Object.entries(STAGES).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </FilterSelect>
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
              </div>
              <Panel className="p-5">
                <Details
                  items={[
                    ['Stage', <StatusBadge key="s" value={deal.stage} />],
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
              <ActivityPanel target={{ dealId: id }} />
              {dialog === 'edit' && <DealModal deal={deal} onClose={() => setDialog(null)} onDone={done} />}
              {(dialog === 'won' || dialog === 'lost') && <OutcomeModal deal={deal} stage={dialog} onClose={() => setDialog(null)} onDone={done} />}
            </>
          );
        }}
      </Resource>
    </>
  );
}
