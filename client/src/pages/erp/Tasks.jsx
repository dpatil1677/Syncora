import { useState } from 'react';
import { FilterSelect, Options, RecordLink, SearchBox } from '../../components/records.jsx';
import { Badge, Button, Cell, ConfirmModal, Details, Empty, Field, FormError, FormModal, Modal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, query, useAction, useDebounced, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { PersonField, TASK_PRIORITIES, TASK_STATUSES } from './shared.jsx';

const PriorityBadge = ({ value }) => <Badge tone={value === 'urgent' || value === 'high' ? 'bad' : 'neutral'}>{TASK_PRIORITIES[value]}</Badge>;

export function TaskModal({ task, projectId, onClose, onDone, onDelete }) {
  const save = ({ dueDate, ...values }) => {
    const body = { ...values, dueDate: dueDate || null };
    return task ? api.put(`/erp/tasks/${task.id}`, body) : api.post('/erp/tasks', { ...body, projectId });
  };
  return (
    <FormModal title={task ? 'Edit task' : 'Add task'} submitLabel={task ? 'Save changes' : 'Add task'} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field label="Title" name="title" defaultValue={task?.title} error={errors.title} />
          <PersonField role="assignee" label="Assigned to" name="assigneeId" current={task?.assignee} error={errors.assigneeId && 'Choose a person'} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Due date" name="dueDate" type="date" defaultValue={task?.dueDate ?? ''} error={errors.dueDate} />
            <Field as="select" label="Priority" name="priority" defaultValue={task?.priority ?? 'normal'}>
              <Options of={TASK_PRIORITIES} />
            </Field>
          </div>
          <Field as="textarea" rows={4} label="Description" name="description" defaultValue={task?.description} error={errors.description} />
          {task && (
            <button type="button" onClick={onDelete} className="text-sm font-medium text-danger hover:underline">
              Delete task
            </button>
          )}
        </>
      )}
    </FormModal>
  );
}

function TaskDetails({ task, onClose }) {
  return (
    <Modal title={task.title} onClose={onClose}>
      <Details
        items={[
          ['Project', task.project?.name],
          ['Assigned to', task.assignee?.name],
          ['Priority', TASK_PRIORITIES[task.priority]],
          ['Due', task.dueDate && formatDate(task.dueDate, 'UTC')],
          ['Description', task.description],
        ]}
      />
      <div className="mt-5 flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
}

/** Tasks with their status editable in place. `canEdit` decides who may change the rest of a task. */
export function TaskTable({ items, showProject = false, locked = false, canEdit, onChange }) {
  const action = useAction();
  const [open, setOpen] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const setStatus = async (task, status) => {
    if ((await action.run(() => api.patch(`/erp/tasks/${task.id}/status`, { status }))).ok) onChange();
  };
  const close = () => {
    setOpen(null);
    setDeleting(null);
    action.clear();
  };
  const changed = () => {
    close();
    onChange();
  };
  const editable = open && !locked && canEdit(open);
  return (
    <>
      <div className="p-4 empty:hidden">{!deleting && <FormError error={action.error} />}</div>
      <Table columns={['Task', ...(showProject ? ['Project'] : []), 'Status', 'Priority', 'Assigned to', 'Due']}>
        {items.map((t) => (
          <tr key={t.id}>
            <Cell className="min-w-48">
              <button type="button" onClick={() => setOpen(t)} className="text-left font-medium text-accent hover:underline">
                {t.title}
              </button>
            </Cell>
            {showProject && <Cell>{t.project?.canOpen ? <RecordLink to={`/app/erp/projects/${t.project.id}`}>{t.project.name}</RecordLink> : t.project?.name}</Cell>}
            <Cell>
              <FilterSelect label={`Status of ${t.title}`} value={t.status} disabled={locked || action.busy} onChange={(status) => setStatus(t, status)}>
                <Options of={TASK_STATUSES} />
              </FilterSelect>
            </Cell>
            <Cell>
              <PriorityBadge value={t.priority} />
            </Cell>
            <Cell>{t.assignee?.name}</Cell>
            <Cell className="whitespace-nowrap">
              {t.dueDate && formatDate(t.dueDate, 'UTC')} {t.overdue && <Badge tone="bad">Overdue</Badge>}
            </Cell>
          </tr>
        ))}
      </Table>
      {open && !editable && <TaskDetails task={open} onClose={close} />}
      {editable && !deleting && <TaskModal task={open} onClose={close} onDone={changed} onDelete={() => setDeleting(open)} />}
      {deleting && (
        <ConfirmModal
          title="Delete this task?"
          confirmLabel="Delete task"
          action={action}
          onClose={close}
          onConfirm={async () => {
            if ((await action.run(() => api.delete(`/erp/tasks/${deleting.id}`))).ok) changed();
          }}
        >
          {deleting.title} will be removed from the project. This cannot be undone.
        </ConfirmModal>
      )}
    </>
  );
}

export default function Tasks() {
  const can = useCan();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ status: 'open', who: 'me', page: 1 });
  const tasks = useResource(`/erp/tasks?${query({ q: useDebounced(text), ...filter })}`);
  const set = (change) => setFilter((f) => ({ ...f, page: 1, ...change }));
  return (
    <>
      <PageHeader title="Tasks" description={can('erp.projects') ? 'Your tasks, and those in projects you manage. Add tasks from a project.' : 'Work assigned to you.'} />
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search tasks"
          value={text}
          onChange={(value) => {
            setText(value);
            set({});
          }}
        />
        <FilterSelect label="Status" value={filter.status} onChange={(status) => set({ status })}>
          <option value="open">Not done</option>
          <option value="overdue">Overdue</option>
          <Options of={TASK_STATUSES} />
          <option value="">Any status</option>
        </FilterSelect>
        {can('erp.projects') && (
          <FilterSelect label="Assigned to" value={filter.who} onChange={(who) => set({ who })}>
            <Options of={{ me: 'Assigned to me', everyone: 'Assigned to anyone' }} />
          </FilterSelect>
        )}
      </div>
      <Panel>
        <Resource of={tasks}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No tasks here">{filter.status === 'open' ? 'Nothing is waiting for you.' : 'Try another filter.'}</Empty>
            ) : (
              <>
                <TaskTable items={data.items} showProject canEdit={(t) => t.project?.canOpen} onChange={tasks.reload} />
                <Pager {...data} onChange={(page) => set({ page })} />
              </>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}
