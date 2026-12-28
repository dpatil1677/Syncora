import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FilterSelect, Options, RecordLink, SearchBox } from '../../components/records.jsx';
import { Button, Cell, ConfirmModal, Empty, Field, FormError, FormModal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, query, useAction, useDebounced, useResource } from '../../lib/hooks.js';
import { formatMoney, toInput, toMinor } from '../../lib/money.js';
import { useCan, useSession } from '../../lib/store.js';
import { ALL_EXPENSE_CATEGORIES, EXPENSE_CATEGORIES, EXPENSE_STATUSES, ExpenseBadge } from './shared.jsx';

/** Adds or edits an expense. `project` fixes it to one project. */
export function ExpenseModal({ expense, project, onClose, onDone }) {
  const can = useCan();
  const { organization } = useSession();
  const choosing = !project && (can('erp.projects') || can('erp.billing'));
  const loaded = useResource(choosing ? '/erp/projects?limit=100' : null).data?.items ?? [];
  // An expense can belong to a project that is not in the list, so it is always offered.
  const current = expense?.project && { ...expense.project, currency: expense.currency };
  const projects = current && !loaded.some((p) => p.id === current.id) ? [current, ...loaded] : loaded;
  const [projectId, setProjectId] = useState(project?.id ?? expense?.project?.id ?? '');
  const currency = project?.currency ?? projects.find((p) => p.id === projectId)?.currency ?? organization.settings.currency;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: organization.settings.timezone }).format(new Date());
  const save = ({ description, category, amount, spentOn }) => {
    const body = { description, category, spentOn, amount: toMinor(amount, currency), projectId: projectId || null };
    return expense ? api.put(`/erp/expenses/${expense.id}`, body) : api.post('/erp/expenses', body);
  };
  const again = expense?.status === 'rejected';
  return (
    <FormModal title={expense ? 'Edit expense' : 'Add expense'} submitLabel={again || !expense ? 'Submit for approval' : 'Save changes'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          {again && <p className="text-sm text-muted">Rejected: {expense.note}. Correct it and submit it again.</p>}
          <Field label="Description" name="description" defaultValue={expense?.description} error={errors.description} />
          {choosing && (
            <Field as="select" label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} error={errors.projectId}>
              <option value="">None, a general business cost</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Field>
          )}
          <Field as="select" label="Category" name="category" defaultValue={expense?.category ?? ''} error={errors.category && 'Choose a category'}>
            <option value="">Choose a category</option>
            <Options of={EXPENSE_CATEGORIES} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Amount paid (${currency})`} name="amount" inputMode="decimal" defaultValue={toInput(expense?.amount, currency)} error={errors.amount} hint="Including any tax" />
            <Field label="Date" name="spentOn" type="date" max={today} defaultValue={expense?.spentOn ?? today} error={errors.spentOn} />
          </div>
        </>
      )}
    </FormModal>
  );
}

const REASONS = {
  rejected: { title: 'Reject this expense?', submitLabel: 'Reject expense', text: 'The person who submitted it can correct it and submit it again.' },
  pending: { title: 'Withdraw this approval?', submitLabel: 'Withdraw approval', text: 'It no longer counts as a cost until it is approved again.' },
};

/** `project` is given when every row belongs to it. */
export function ExpenseTable({ items, project, onChange }) {
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const done = () => {
    close();
    onChange();
  };
  const decide = (expense, status, note) => api.patch(`/erp/expenses/${expense.id}/decision`, { status, note });
  const approve = async (expense) => {
    if ((await action.run(() => decide(expense, 'approved'))).ok) onChange();
  };
  const reason = REASONS[dialog?.type];
  return (
    <>
      <div className="p-4 empty:hidden">{!dialog && <FormError error={action.error} />}</div>
      <Table columns={['Expense', ...(project ? [] : ['Project']), 'Date', 'Amount', 'Status', 'Actions']}>
        {items.map((e) => (
          <tr key={e.id}>
            <Cell className="min-w-44">
              <span className="font-medium">{e.description}</span>
              <span className="block text-muted">
                {ALL_EXPENSE_CATEGORIES[e.category]}, by {e.submittedBy?.name ?? 'a former member'}
              </span>
            </Cell>
            {!project && <Cell>{e.project ? <RecordLink to={`/app/erp/projects/${e.project.id}`}>{e.project.name}</RecordLink> : 'General'}</Cell>}
            <Cell className="whitespace-nowrap">{formatDate(e.spentOn, 'UTC')}</Cell>
            <Cell className="whitespace-nowrap tabular-nums">{formatMoney(e.amount, e.currency)}</Cell>
            <Cell>
              <ExpenseBadge status={e.status} />
              {e.note && <span className="mt-1 block max-w-48 text-muted">{e.note}</span>}
            </Cell>
            <Cell>
              <div className="flex justify-end gap-1">
                {e.canEdit && (
                  <>
                    <Button variant="ghost" onClick={() => setDialog({ type: 'delete', expense: e })}>
                      Delete
                    </Button>
                    <Button variant="ghost" onClick={() => setDialog({ type: 'edit', expense: e })}>
                      Edit
                    </Button>
                  </>
                )}
                {e.canDecide && e.status === 'pending' && (
                  <>
                    <Button variant="ghost" onClick={() => setDialog({ type: 'rejected', expense: e })}>
                      Reject
                    </Button>
                    <Button variant="secondary" disabled={action.busy} onClick={() => approve(e)}>
                      Approve
                    </Button>
                  </>
                )}
                {e.canDecide && e.status === 'approved' && (
                  <Button variant="ghost" onClick={() => setDialog({ type: 'pending', expense: e })}>
                    Withdraw
                  </Button>
                )}
              </div>
            </Cell>
          </tr>
        ))}
      </Table>
      {dialog?.type === 'edit' && <ExpenseModal expense={dialog.expense} project={project} onClose={close} onDone={done} />}
      {reason && (
        <FormModal title={reason.title} submitLabel={reason.submitLabel} onClose={close} onSubmit={({ note }) => decide(dialog.expense, dialog.type, note)} onDone={done}>
          {(errors) => (
            <>
              <p className="text-sm text-muted">{reason.text}</p>
              <Field label="Reason" name="note" error={errors.note} />
            </>
          )}
        </FormModal>
      )}
      {dialog?.type === 'delete' && (
        <ConfirmModal
          title="Delete this expense?"
          confirmLabel="Delete expense"
          action={action}
          onClose={close}
          onConfirm={async () => {
            if ((await action.run(() => api.delete(`/erp/expenses/${dialog.expense.id}`))).ok) done();
          }}
        >
          {dialog.expense.description} will be removed. This cannot be undone.
        </ConfirmModal>
      )}
    </>
  );
}

export default function Expenses() {
  const can = useCan();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ status: '', category: '', page: 1 });
  const [adding, setAdding] = useState(false);
  const q = useDebounced(text);
  const expenses = useResource(`/erp/expenses?${query({ q, ...filter })}`);
  const set = (change) => setFilter((f) => ({ ...f, page: 1, ...change }));
  return (
    <>
      <PageHeader title="Expenses" description="Project and general business costs. Only approved ones count in reports.">
        {can('erp.expenses') && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            Add expense
          </Button>
        )}
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search expenses"
          value={text}
          onChange={(value) => {
            setText(value);
            set({});
          }}
        />
        <FilterSelect label="Status" value={filter.status} onChange={(status) => set({ status })}>
          <option value="">Any status</option>
          <Options of={EXPENSE_STATUSES} />
        </FilterSelect>
        <FilterSelect label="Category" value={filter.category} onChange={(category) => set({ category })}>
          <option value="">Any category</option>
          <Options of={ALL_EXPENSE_CATEGORIES} />
        </FilterSelect>
      </div>
      <Panel>
        <Resource of={expenses}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No expenses here" />
            ) : (
              <>
                <ExpenseTable items={data.items} onChange={expenses.reload} />
                <Pager {...data} onChange={(page) => set({ page })} />
              </>
            )
          }
        </Resource>
      </Panel>
      {adding && (
        <ExpenseModal
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            expenses.reload();
          }}
        />
      )}
    </>
  );
}
