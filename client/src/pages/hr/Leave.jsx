import clsx from 'clsx';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FilterSelect, Options } from '../../components/records.jsx';
import { Button, Empty, Field, FormModal, PageHeader, Panel, Resource } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import LeaveBalances from './LeaveBalances.jsx';
import { Allowances, Holidays } from './LeaveRules.jsx';
import { formatDay, formatDays, LEAVE_TYPES, LeaveRequests, MonthPicker, NoRecord, REQUEST_STATUSES, Tabs, useClock } from './shared.jsx';

function RequestModal({ onClose, onDone }) {
  const { today } = useClock();
  const [from, setFrom] = useState(today);
  const [halfDay, setHalfDay] = useState(false);
  const [type, setType] = useState('annual');
  const year = from.slice(0, 4);
  const balance = useResource(`/hr/balances?year=${/^20\d\d$/.test(year) ? year : today.slice(0, 4)}`);
  const current = balance.data?.items.find((b) => b.type === type);
  const save = ({ to, reason }) => api.post('/hr/leaves', { type, from, to: halfDay ? from : to, halfDay, reason });
  return (
    <FormModal title="Request leave" submitLabel="Ask for approval" onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field as="select" label="Type" value={type} onChange={(e) => setType(e.target.value)} hint={typeof current?.left === 'number' ? `${formatDays(Math.max(0, current.left))} left in ${balance.data.year}` : undefined} error={errors.type}>
            <Options of={LEAVE_TYPES} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={halfDay ? 'Date' : 'First day'} type="date" value={from} onChange={(e) => setFrom(e.target.value)} error={errors.from} />
            {!halfDay && <Field key={from} label="Last day" name="to" type="date" min={from} defaultValue={from} error={errors.to} />}
          </div>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={halfDay} onChange={(e) => setHalfDay(e.target.checked)} />
            Only half a day
          </label>
          <Field label="Reason" name="reason" hint="Your manager and HR see this. Colleagues do not." error={errors.reason} />
        </>
      )}
    </FormModal>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** A month of approved leave: a grid on wide screens, and only the days with absences on phones. */
function Calendar({ version }) {
  const { today } = useClock();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const dates = Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const offset = (new Date(`${dates[0]}T00:00:00Z`).getUTCDay() + 6) % 7;
  const away = useResource(`/hr/availability?from=${dates[0]}&to=${dates.at(-1)}&v=${version}`);
  return (
    <>
      <div className="mb-3">
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      <Panel className="overflow-hidden">
        <Resource of={away}>
          {({ items, holidays }) => (
            <>
              <div aria-hidden className="hidden grid-cols-7 border-b border-line text-sm text-muted md:grid">
                {WEEKDAYS.map((d) => (
                  <span key={d} className="px-3 py-2 font-medium">
                    {d}
                  </span>
                ))}
              </div>
              <ol className="md:grid md:grid-cols-7">
                {offset > 0 && <li aria-hidden style={{ gridColumn: `span ${offset}` }} className="-mb-px hidden border-r border-b border-line md:block" />}
                {dates.map((date, i) => {
                  const people = items.filter((l) => l.from <= date && l.to >= date);
                  return (
                    <li
                      key={date}
                      className={clsx('-mr-px -mb-px border-r border-b border-line px-3 py-2 text-sm md:min-h-24', people.length === 0 && !holidays[date] && 'hidden md:block')}
                    >
                      <span className={clsx('tabular-nums', date === today ? 'font-semibold text-accent' : 'text-muted')}>
                        <span className="md:hidden">{formatDay(date)}</span>
                        <span className="hidden md:inline">{i + 1}</span>
                      </span>
                      {holidays[date] && <span className="mt-1 block text-xs font-medium break-words">{holidays[date]}</span>}
                      {people.map((l) => (
                        <span key={l.id} className="mt-1 block truncate rounded bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent-dark" title={l.name}>
                          {l.name}
                          {l.halfDay && ' (half day)'}
                        </span>
                      ))}
                    </li>
                  );
                })}
              </ol>
              {items.length === 0 && Object.keys(holidays).length === 0 && (
                <div className="md:hidden">
                  <Empty title="Nobody is away this month" />
                </div>
              )}
            </>
          )}
        </Resource>
      </Panel>
    </>
  );
}

function Team({ version, onChange }) {
  const [status, setStatus] = useState('pending');
  return (
    <>
      <div className="mb-3">
        <FilterSelect label="Status" value={status} onChange={setStatus}>
          <option value="">Any status</option>
          <Options of={REQUEST_STATUSES} />
        </FilterSelect>
      </div>
      <LeaveRequests key={status} params={{ scope: 'review', status }} version={version} empty={status === 'pending' ? 'Nothing to decide' : 'No requests here'} onChange={onChange} />
    </>
  );
}

export default function Leave() {
  const can = useCan();
  const me = useResource('/hr/me');
  const [tab, setTab] = useState(null);
  const [version, setVersion] = useState(0);
  const [asking, setAsking] = useState(false);
  const changed = () => {
    setVersion((v) => v + 1);
    me.reload();
  };
  return (
    <>
      <PageHeader title="Leave" description="Requests, decisions and who is away.">
        {me.data?.employee?.status === 'active' && (
          <Button onClick={() => setAsking(true)}>
            <Plus aria-hidden className="size-4" />
            Request leave
          </Button>
        )}
      </PageHeader>
      <Resource of={me}>
        {({ employee, canReview }) => {
          const shown = tab ?? (canReview ? 'team' : 'mine');
          return (
            <>
              <Tabs label="View" value={shown} onChange={setTab} of={{ ...(canReview && { team: 'To decide' }), mine: 'Mine', calendar: 'Calendar', holidays: 'Holidays', ...(can('hr.manage') && { allowances: 'Allowances' }) }} />
              {shown === 'team' && <Team version={version} onChange={changed} />}
              {shown === 'calendar' && <Calendar version={version} />}
              {shown === 'holidays' && <Holidays onChange={changed} />}
              {shown === 'allowances' && <Allowances onChange={changed} />}
              {shown === 'mine' && !employee && <NoRecord />}
              {shown === 'mine' && employee && (
                <>
                  <LeaveBalances version={version} />
                  <h2 className="mt-8 mb-3 font-semibold">Requests</h2>
                  <LeaveRequests params={{ scope: 'mine' }} version={version} empty="No leave requests yet" onChange={changed} />
                </>
              )}
            </>
          );
        }}
      </Resource>
      {asking && (
        <RequestModal
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            setTab('mine');
            changed();
          }}
        />
      )}
    </>
  );
}
