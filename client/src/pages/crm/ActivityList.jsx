import clsx from 'clsx';
import { CalendarClock, CornerDownRight, Phone, Plus, StickyNote } from 'lucide-react';
import { useState } from 'react';
import { Button, ConfirmModal, Empty, Field, FormError, FormModal, Pager, Panel, Resource, Section } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, query, useAction, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { Options, RecordLink } from './shared.jsx';

export const TYPES = { call: 'Call', meeting: 'Meeting', follow_up: 'Follow-up', note: 'Note' };
const icons = { call: Phone, meeting: CalendarClock, follow_up: CornerDownRight, note: StickyNote };

/** ISO time to the local value a datetime-local input expects. */
const toLocalInput = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const isOverdue = (a) => a.type !== 'note' && !a.completedAt && new Date(a.dueAt) < new Date();

/** planning leaves out notes, which record what happened instead of something to do. */
export function ActivityModal({ activity, target, planning = false, onClose, onDone }) {
  const [type, setType] = useState(activity?.type ?? (planning ? 'follow_up' : 'call'));
  const { note, ...plannable } = TYPES;
  const adding = planning ? 'Plan next step' : 'Add activity';
  const save = (values) => {
    const body = { ...values, dueAt: values.dueAt ? new Date(values.dueAt).toISOString() : null };
    return activity ? api.put(`/crm/activities/${activity.id}`, body) : api.post('/crm/activities', { ...body, ...target });
  };
  return (
    <FormModal title={activity ? 'Edit activity' : adding} submitLabel={activity ? 'Save changes' : adding} onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field as="select" label="Type" name="type" value={type} onChange={(e) => setType(e.target.value)}>
            <Options of={planning ? plannable : { ...plannable, note }} />
          </Field>
          <Field label="Subject" name="subject" defaultValue={activity?.subject} error={errors.subject} />
          {type !== 'note' && (
            <Field label="When" name="dueAt" type="datetime-local" defaultValue={toLocalInput(activity?.dueAt)} hint="The record owner is reminded at this time." error={errors.dueAt} />
          )}
          <Field as="textarea" rows={4} label="Notes" name="notes" defaultValue={activity?.notes} error={errors.notes} />
        </>
      )}
    </FormModal>
  );
}

/** Rows with completion, editing and deletion. */
export function ActivityRows({ items, onChange, showAbout = false }) {
  const can = useCan();
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const writable = can('crm.write');
  const close = () => {
    setDialog(null);
    action.clear();
  };
  const run = async (fn) => {
    if ((await action.run(fn)).ok) {
      setDialog(null);
      onChange();
    }
  };
  return (
    <>
      {!dialog && <FormError error={action.error} />}
      <ul className="divide-y divide-line">
        {items.map((a) => {
          const Icon = icons[a.type];
          const done = Boolean(a.completedAt);
          return (
            <li key={a.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 p-4 text-sm">
              {a.type === 'note' ? (
                <Icon aria-hidden className="mt-0.5 size-4.5 text-muted" />
              ) : (
                <input
                  type="checkbox"
                  aria-label={`${done ? 'Reopen' : 'Complete'} ${a.subject}`}
                  checked={done}
                  disabled={!writable || action.busy}
                  onChange={() => run(() => api.patch(`/crm/activities/${a.id}/completion`, { completed: !done }))}
                  className="mt-0.5"
                />
              )}
              <div className="min-w-0 flex-1 basis-56">
                <p className={clsx('font-medium', done && 'text-muted line-through')}>{a.subject}</p>
                <p className="mt-0.5 flex flex-wrap gap-x-2 text-muted">
                  <span>{TYPES[a.type]}</span>
                  <span className={clsx(isOverdue(a) && 'font-semibold text-danger')}>
                    {isOverdue(a) && 'Overdue: '}
                    {formatDate(a.dueAt ?? a.createdAt, undefined, true)}
                  </span>
                  {a.assignee && <span>{a.assignee.name}</span>}
                  {showAbout && a.about.id && <RecordLink to={`/app/crm/${a.about.type}s/${a.about.id}`}>{a.about.name}</RecordLink>}
                </p>
                {a.notes && <p className="mt-2 break-words whitespace-pre-line">{a.notes}</p>}
              </div>
              {writable && (
                <div className="flex">
                  <Button variant="ghost" aria-label={`Edit ${a.subject}`} onClick={() => setDialog({ type: 'edit', activity: a })}>
                    Edit
                  </Button>
                  <Button variant="ghost" aria-label={`Delete ${a.subject}`} onClick={() => setDialog({ type: 'delete', activity: a })}>
                    Delete
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {dialog?.type === 'edit' && (
        <ActivityModal
          activity={dialog.activity}
          onClose={close}
          onDone={() => {
            close();
            onChange();
          }}
        />
      )}
      {dialog?.type === 'delete' && (
        <ConfirmModal title="Delete this activity?" confirmLabel="Delete activity" action={action} onClose={close} onConfirm={() => run(() => api.delete(`/crm/activities/${dialog.activity.id}`))}>
          “{dialog.activity.subject}” is removed from the history. This cannot be undone.
        </ConfirmModal>
      )}
    </>
  );
}

/** History and planned work of one lead, deal or customer. target is e.g. { dealId }. A new revision reloads it, onChange reports its own changes. */
export function ActivityPanel({ target, canAdd = true, revision, onChange }) {
  const can = useCan();
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const activities = useResource(`/crm/activities?${query({ ...target, page })}`, revision);
  const changed = () => {
    activities.reload();
    onChange?.();
  };
  return (
    <Section
      title="Activity"
      action={
        canAdd &&
        can('crm.write') && (
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            Add activity
          </Button>
        )
      }
    >
      <Panel>
        <Resource of={activities}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No activity yet">Record a call, plan a follow-up or write a note.</Empty>
            ) : (
              <>
                <ActivityRows items={data.items} onChange={changed} />
                <Pager {...data} onChange={setPage} />
              </>
            )
          }
        </Resource>
      </Panel>
      {adding && (
        <ActivityModal
          target={target}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            changed();
          }}
        />
      )}
    </Section>
  );
}
