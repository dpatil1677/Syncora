import clsx from 'clsx';
import { CalendarCheck, ChevronRight, ClipboardCheck, ListTodo, UserRoundSearch } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { RecordLink } from '../components/records.jsx';
import { Button, FormError, Panel, Resource } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { formatDate, useAction, useResource } from '../lib/hooks.js';
import { formatMoney } from '../lib/money.js';
import { useCan, useSession } from '../lib/store.js';
import { ResultModal } from './hr/Interviews.jsx';
import { WebLink } from './hr/recruiting.jsx';
import { formatDay, formatPeriod } from './hr/shared.jsx';

const ACTIVITY_TYPES = { call: 'Call', meeting: 'Meeting', follow_up: 'Follow-up' };
const formatTime = (instant, timeZone) => new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone }).format(new Date(instant));
const isToday = (instant) => new Date(instant).toDateString() === new Date().toDateString();
const formatMonth = (month) => new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

const requests = {
  leave: { title: (a) => `Leave for ${a.person}`, detail: formatPeriod, to: () => '/app/hr/leave' },
  correction: { title: (a) => `Attendance of ${a.person}`, detail: (a) => `Correct ${formatDay(a.date)}`, to: () => '/app/hr/attendance' },
  expense: { title: (a) => a.description, detail: (a) => `${formatMoney(a.amount, a.currency)} from ${a.person}`, to: () => '/app/erp/expenses' },
  payroll: { title: (a) => `Payroll for ${formatMonth(a.period)}`, detail: () => 'Ready to approve', to: (a) => `/app/hr/payroll/${a.id}` },
};

function Group({ icon: Icon, title, left, shown, total, empty, to, children }) {
  return (
    <section className="min-w-0 p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Icon aria-hidden className="size-4.5 text-accent" />
        {title}
        {left > 0 && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-dark tabular-nums">{left}</span>}
      </h3>
      {total === 0 ? <p className="mt-3 text-sm text-muted">{empty}</p> : <ul className="mt-2 -mb-1">{children}</ul>}
      {total > shown && (
        <p className="mt-3 text-sm">
          {to ? <RecordLink to={to}>See all {total}</RecordLink> : <span className="text-muted">And {total - shown} more</span>}
        </p>
      )}
    </section>
  );
}

/** One thing to do. Ticking it completes it; it stays in place, crossed out, so a slip can be undone. */
function Row({ id, name, detail, when, overdue, done, disabled, onToggle }) {
  return (
    <li>
      <div className="flex items-start gap-3 py-2 text-sm">
        <input type="checkbox" checked={done} disabled={disabled} onChange={onToggle} id={id} aria-label={`${done ? 'Reopen' : 'Complete'} ${name}`} className="mt-0.5 shrink-0" />
        <span className="min-w-0">
          <label htmlFor={id} className={clsx('block font-medium wrap-break-word', done && 'text-muted line-through', !disabled && 'cursor-pointer')}>
            {name}
          </label>
          <span className="block wrap-break-word text-muted">
            <span className={clsx(overdue && !done && 'font-semibold text-danger')}>{when}</span>
            {detail && <>, {detail}</>}
          </span>
        </span>
      </div>
    </li>
  );
}

/** Interviews are set in the company's time zone, so their times are shown in it. */
function Interviews({ list, left, done, onReported }) {
  const can = useCan();
  const { timezone } = useSession().organization.settings;
  const [open, setOpen] = useState(null);
  return (
    <div className="border-b border-line">
      <Group icon={UserRoundSearch} title="Interviews" left={left} shown={list.items.length} total={list.total} to={can('hr.self') ? '/app/hr/me' : undefined}>
        {list.items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 text-sm">
            <div className="min-w-0">
              <p className="font-medium wrap-break-word">{i.candidate.name}</p>
              <p className="flex flex-wrap gap-x-3 wrap-break-word text-muted">
                <span className={clsx(i.overdue && !done.includes(i.id) && 'font-semibold text-danger')}>
                  {i.overdue ? `No result since ${formatDate(i.at, timezone)}` : formatTime(i.at, timezone)}
                </span>
                <span>{i.job}</span>
                {i.place && <WebLink href={i.place} />}
                {i.candidate.resumeUrl && <WebLink href={i.candidate.resumeUrl}>Resume</WebLink>}
              </p>
            </div>
            {done.includes(i.id) ? (
              <p className="text-muted">Result saved</p>
            ) : (
              <Button variant="secondary" aria-label={`Record result for ${i.candidate.name}`} onClick={() => setOpen(i)}>
                Record result
              </Button>
            )}
          </li>
        ))}
      </Group>
      {open && (
        <ResultModal
          interview={open}
          name={open.candidate.name}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            onReported(open.id);
          }}
        />
      )}
    </div>
  );
}

function Lists({ data, onChange }) {
  const can = useCan();
  const action = useAction();
  // Ids ticked since the list was loaded.
  const [done, setDone] = useState([]);
  const { interviews, tasks, followUps, approvals } = data;
  const toggle = async (id, send) => {
    const finished = !done.includes(id);
    if (!(await action.run(() => send(finished))).ok) return;
    setDone((ids) => (finished ? [...ids, id] : ids.filter((i) => i !== id)));
    onChange();
  };
  const left = (list) => list.total - list.items.filter((i) => done.includes(i.id)).length;
  const groups = [tasks, followUps, approvals].filter(Boolean).length;
  return (
    <>
      <div className="px-5 pt-5 empty:hidden">
        <FormError error={action.error} />
      </div>
      {interviews && (
        <Interviews
          list={interviews}
          left={left(interviews)}
          done={done}
          onReported={(id) => {
            setDone((ids) => [...ids, id]);
            onChange();
          }}
        />
      )}
      <div className={clsx('grid divide-y divide-line lg:divide-x lg:divide-y-0', { 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3' }[groups])}>
        {tasks && (
          <Group icon={ListTodo} title="Tasks" left={left(tasks)} shown={tasks.items.length} total={tasks.total} empty="No tasks due today." to="/app/erp/tasks">
            {tasks.items.map((t) => (
              <Row
                key={t.id}
                id={t.id}
                name={t.title}
                when={t.overdue ? `Overdue since ${formatDay(t.dueDate)}` : 'Due today'}
                overdue={t.overdue}
                detail={t.project}
                done={done.includes(t.id)}
                disabled={action.busy}
                onToggle={() => toggle(t.id, (finished) => api.patch(`/erp/tasks/${t.id}/status`, { status: finished ? 'done' : t.status }))}
              />
            ))}
          </Group>
        )}
        {followUps && (
          <Group icon={CalendarCheck} title="Follow-ups" left={left(followUps)} shown={followUps.items.length} total={followUps.total} empty="No follow-ups due today." to="/app/crm/activities">
            {followUps.items.map((a) => (
              <Row
                key={a.id}
                id={a.id}
                name={a.subject}
                when={a.overdue ? `Overdue since ${isToday(a.dueAt) ? formatTime(a.dueAt) : formatDate(a.dueAt)}` : `${ACTIVITY_TYPES[a.type]} at ${formatTime(a.dueAt)}`}
                overdue={a.overdue}
                detail={a.about && <RecordLink to={`/app/crm/${a.about.type}s/${a.about.id}`}>{a.about.name}</RecordLink>}
                done={done.includes(a.id)}
                disabled={action.busy || !can('crm.write')}
                onToggle={() => toggle(a.id, (completed) => api.patch(`/crm/activities/${a.id}/completion`, { completed }))}
              />
            ))}
          </Group>
        )}
        {approvals && (
          <Group icon={ClipboardCheck} title="Approvals" left={approvals.total} shown={approvals.items.length} total={approvals.total} empty="Nothing to approve.">
            {approvals.items.map((a) => {
              const { title, detail, to } = requests[a.kind];
              return (
                <li key={a.id}>
                  <Link to={to(a)} className="group flex items-center justify-between gap-3 rounded-lg py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block font-medium wrap-break-word group-hover:text-accent">{title(a)}</span>
                      <span className="block wrap-break-word text-muted">{detail(a)}</span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                  </Link>
                </li>
              );
            })}
          </Group>
        )}
      </div>
    </>
  );
}

/** What is waiting for the signed-in person. Hidden from people who never have any of it. */
export default function Today({ onChange }) {
  const list = useResource('/dashboard/today');
  const { data } = list;
  if (data && !data.interviews && !data.tasks && !data.followUps && !data.approvals) return null;
  return (
    <section className="mb-8 animate-rise">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-semibold">Today</h2>
        {data && <p className="text-sm text-muted">{formatDay(data.date)}</p>}
      </div>
      <Panel>
        <Resource of={list}>{(loaded) => <Lists data={loaded} onChange={onChange} />}</Resource>
      </Panel>
    </section>
  );
}
