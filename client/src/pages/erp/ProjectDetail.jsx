import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BackLink, FilterSelect, Options, RecordLink } from '../../components/records.jsx';
import { Badge, Button, buttonClass, Cell, ConfirmModal, Details, Empty, Field, FormError, FormModal, PageHeader, Panel, Resource, Section, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, useAction, useResource } from '../../lib/hooks.js';
import { formatMoney, toInput, toMinor } from '../../lib/money.js';
import { useCan } from '../../lib/store.js';
import { ExpenseModal, ExpenseTable } from './Expenses.jsx';
import { InvoiceTable } from './Invoices.jsx';
import { EditProjectModal } from './Projects.jsx';
import { isClosed, MilestoneBadge, PROJECT_STATUSES, ProjectBadge } from './shared.jsx';
import { TaskModal, TaskTable } from './Tasks.jsx';

function MilestoneModal({ milestone, project, onClose, onDone }) {
  const save = ({ name, dueDate, amount }) => {
    const body = { name, dueDate: dueDate || null, amount: toMinor(amount, project.currency) };
    return milestone ? api.put(`/erp/milestones/${milestone.id}`, body) : api.post(`/erp/projects/${project.id}/milestones`, body);
  };
  return (
    <FormModal title={milestone ? 'Edit milestone' : 'Add milestone'} submitLabel={milestone ? 'Save changes' : 'Add milestone'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field label="Name" name="name" defaultValue={milestone?.name} error={errors.name} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Due date" name="dueDate" type="date" defaultValue={milestone?.dueDate ?? ''} error={errors.dueDate} />
            <Field label={`Billing amount (${project.currency})`} name="amount" inputMode="decimal" defaultValue={toInput(milestone?.amount, project.currency)} error={errors.amount} hint="Before tax. Leave empty if it is not billed." />
          </div>
        </>
      )}
    </FormModal>
  );
}

function Milestones({ project, milestones, canRun, canBill, onChange }) {
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const editable = canRun && !isClosed(project.status);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = () => {
    close();
    onChange();
  };
  const setStatus = async (m, status) => {
    if ((await action.run(() => api.patch(`/erp/milestones/${m.id}/status`, { status }))).ok) onChange();
  };
  const step = (m, status, label, variant = 'secondary') => (
    <Button variant={variant} disabled={action.busy} onClick={() => setStatus(m, status)}>
      {label}
    </Button>
  );
  return (
    <Section
      title="Milestones"
      action={
        editable && (
          <Button variant="secondary" onClick={() => setDialog({ type: 'edit' })}>
            <Plus aria-hidden className="size-4" />
            Add milestone
          </Button>
        )
      }
    >
      <Panel>
        <div className="p-4 empty:hidden">{!dialog && <FormError error={action.error} />}</div>
        {milestones.length === 0 ? (
          <Empty title="No milestones yet">{editable && 'Milestones mark the steps you deliver and bill.'}</Empty>
        ) : (
          <Table columns={['Milestone', 'Due', 'Amount', 'Status', 'Actions']}>
            {milestones.map((m) => (
              <tr key={m.id}>
                <Cell className="min-w-40 font-medium">{m.name}</Cell>
                <Cell className="whitespace-nowrap">{m.dueDate && formatDate(m.dueDate, 'UTC')}</Cell>
                <Cell className="tabular-nums">{m.amount === null ? 'Not billed' : formatMoney(m.amount, project.currency)}</Cell>
                <Cell>
                  <MilestoneBadge milestone={m} />
                </Cell>
                <Cell>
                  <div className="flex justify-end gap-2">
                    {editable && m.status === 'pending' && (
                      <>
                        <Button variant="ghost" onClick={() => setDialog({ type: 'delete', milestone: m })}>
                          Delete
                        </Button>
                        <Button variant="ghost" onClick={() => setDialog({ type: 'edit', milestone: m })}>
                          Edit
                        </Button>
                        {step(m, 'completed', 'Mark complete')}
                      </>
                    )}
                    {m.status === 'completed' && (
                      <>
                        {editable && step(m, 'pending', 'Reopen', 'ghost')}
                        {canBill && step(m, 'approved', 'Approve')}
                      </>
                    )}
                    {canBill && m.status === 'approved' && !m.invoice && (
                      <>
                        {step(m, 'completed', 'Withdraw approval', 'ghost')}
                        {m.amount !== null && (
                          <Link to={`/app/erp/invoices/new?project=${project.id}&milestone=${m.id}`} className={buttonClass('secondary')}>
                            Create invoice
                          </Link>
                        )}
                      </>
                    )}
                    {m.invoice && <RecordLink to={`/app/erp/invoices/${m.invoice.id}`}>{m.invoice.number ?? 'Draft invoice'}</RecordLink>}
                  </div>
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      {dialog?.type === 'edit' && <MilestoneModal milestone={dialog.milestone} project={project} onClose={close} onDone={done} />}
      {dialog?.type === 'delete' && (
        <ConfirmModal
          title="Delete this milestone?"
          confirmLabel="Delete milestone"
          action={action}
          onClose={close}
          onConfirm={async () => {
            if ((await action.run(() => api.delete(`/erp/milestones/${dialog.milestone.id}`))).ok) done();
          }}
        >
          {dialog.milestone.name} will be removed. This cannot be undone.
        </ConfirmModal>
      )}
    </Section>
  );
}

const Amount = ({ label, value, currency }) => (
  <div className="-mr-px -mb-px border-r border-b border-line p-5">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="mt-1 text-base font-semibold break-words sm:text-lg tabular-nums">{formatMoney(value, currency)}</dd>
  </div>
);

export default function ProjectDetail({ id }) {
  const can = useCan();
  const navigate = useNavigate();
  const resource = useResource(`/erp/projects/${id}`);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = () => {
    close();
    resource.reload();
  };
  const setStatus = async (status) => {
    if ((await action.run(() => api.patch(`/erp/projects/${id}/status`, { status }))).ok) resource.reload();
  };
  return (
    <>
      <BackLink to="/app/erp/projects">Projects</BackLink>
      <Resource of={resource}>
        {({ project, milestones, tasks, invoices, expenses, billing, canRun, canBill }) => {
          const editable = canRun && !isClosed(project.status);
          const finished = tasks.filter((t) => t.status === 'done').length;
          return (
            <>
              <PageHeader title={project.name} description={project.number}>
                {canRun && (
                  <div className="flex flex-wrap gap-2">
                    {project.status === 'planned' && invoices.length + expenses.length === 0 && (
                      <Button variant="ghost" onClick={() => setDialog('delete')}>
                        Delete
                      </Button>
                    )}
                    {editable && (
                      <Button variant="secondary" onClick={() => setDialog('edit')}>
                        Edit
                      </Button>
                    )}
                    <FilterSelect label="Status" value={project.status} disabled={action.busy} onChange={setStatus}>
                      <Options of={PROJECT_STATUSES} />
                    </FilterSelect>
                  </div>
                )}
              </PageHeader>
              <div className="mb-4 empty:hidden">{!dialog && <FormError error={action.error} />}</div>
              <Panel className="p-5">
                <Details
                  items={[
                    ['Status', <ProjectBadge key="s" status={project.status} />],
                    ['Manager', project.manager?.name],
                    ['Customer', can('crm.all') ? <RecordLink key="c" to={`/app/crm/customers/${project.customer.id}`}>{project.customer.name}</RecordLink> : project.customer.name],
                    ['Tasks', tasks.length > 0 ? `${finished} of ${tasks.length} done` : ''],
                    ['Start date', project.startDate && formatDate(project.startDate, 'UTC')],
                    [
                      'Deadline',
                      project.dueDate && (
                        <span key="d">
                          {formatDate(project.dueDate, 'UTC')} {project.overdue && <Badge tone="bad">Overdue</Badge>}
                        </span>
                      ),
                    ],
                    ['Description', project.description],
                  ]}
                />
              </Panel>
              <Panel className="mt-4 overflow-hidden">
                <dl className="grid grid-cols-2 lg:grid-cols-3">
                  <Amount label="Deal value" value={project.value} currency={project.currency} />
                  <Amount label="Invoiced" value={billing.invoiced} currency={project.currency} />
                  <Amount label="Received" value={billing.received} currency={project.currency} />
                  <Amount label="Outstanding" value={billing.outstanding} currency={project.currency} />
                  <Amount label="Approved costs" value={billing.costs} currency={project.currency} />
                  <Amount label="Contribution" value={billing.contribution} currency={project.currency} />
                </dl>
                <p className="border-t border-line px-5 py-3 text-sm text-muted">Contribution is what was invoiced before tax, minus approved costs.</p>
              </Panel>
              <Section
                title="Tasks"
                action={
                  editable && (
                    <Button variant="secondary" onClick={() => setDialog('task')}>
                      <Plus aria-hidden className="size-4" />
                      Add task
                    </Button>
                  )
                }
              >
                <Panel>
                  {tasks.length === 0 ? (
                    <Empty title="No tasks yet" />
                  ) : (
                    <TaskTable items={tasks} locked={!editable} canEdit={() => true} onChange={resource.reload} />
                  )}
                </Panel>
              </Section>
              <Milestones project={project} milestones={milestones} canRun={canRun} canBill={canBill} onChange={resource.reload} />
              <Section
                title="Invoices"
                action={
                  canBill && (
                    <Link to={`/app/erp/invoices/new?project=${id}`} className={buttonClass('secondary')}>
                      <Plus aria-hidden className="size-4" />
                      New invoice
                    </Link>
                  )
                }
              >
                <Panel>{invoices.length === 0 ? <Empty title="No invoices yet" /> : <InvoiceTable items={invoices} />}</Panel>
              </Section>
              <Section
                title="Expenses"
                action={
                  can('erp.expenses') && (
                    <Button variant="secondary" onClick={() => setDialog('expense')}>
                      <Plus aria-hidden className="size-4" />
                      Add expense
                    </Button>
                  )
                }
              >
                <Panel>{expenses.length === 0 ? <Empty title="No expenses yet" /> : <ExpenseTable items={expenses} project={project} onChange={resource.reload} />}</Panel>
              </Section>
              {dialog === 'edit' && <EditProjectModal project={project} onClose={close} onDone={done} />}
              {dialog === 'task' && <TaskModal projectId={id} onClose={close} onDone={done} />}
              {dialog === 'expense' && <ExpenseModal project={project} onClose={close} onDone={done} />}
              {dialog === 'delete' && (
                <ConfirmModal
                  title={`Delete ${project.name}?`}
                  confirmLabel="Delete project"
                  action={action}
                  onClose={close}
                  onConfirm={async () => {
                    if ((await action.run(() => api.delete(`/erp/projects/${id}`))).ok) navigate('/app/erp/projects', { replace: true });
                  }}
                >
                  Its tasks and milestones are deleted too. This cannot be undone. The deal stays won, and can start a new project.
                </ConfirmModal>
              )}
            </>
          );
        }}
      </Resource>
    </>
  );
}
