import { useState } from 'react';
import { Badge, Button, Cell, ConfirmModal, Empty, Field, FormError, FormModal, Pager, Panel, Resource, Table, Tabs } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDate, query, useAction, useResource } from '../../lib/hooks.js';
import { useSession } from '../../lib/store.js';

export const EMPLOYMENT_TYPES = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern' };
export const LEAVE_TYPES = { annual: 'Annual', sick: 'Sick', casual: 'Casual', unpaid: 'Unpaid' };
export const REQUEST_STATUSES = { pending: 'Awaiting decision', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
const DAY_STATES = { present: 'Present', leave: 'On leave', half_leave: 'Half day leave', day_off: 'Day off', holiday: 'Holiday', missing: 'Not recorded' };

export const RequestBadge = ({ status }) => <Badge tone={{ approved: 'good', rejected: 'bad' }[status]}>{REQUEST_STATUSES[status]}</Badge>;
export const DayBadge = ({ day }) => (
  <Badge tone={{ present: 'good', missing: 'bad' }[day.state]}>
    {day.state === 'holiday' ? day.holiday : DAY_STATES[day.state]}
    {day.state === 'present' && day.halfDay && ', half day leave'}
  </Badge>
);

export const formatDay = (date) => formatDate(date, 'UTC');
export const formatPeriod = ({ from, to, halfDay }) => (from === to ? `${formatDay(from)}${halfDay ? ', half day' : ''}` : `${formatDay(from)} to ${formatDay(to)}`);
export const formatDays = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
export const formatHours = (minutes) => `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;

/** Clock times and today's date in the organization's time zone. */
export function useClock() {
  const { timezone } = useSession().organization.settings;
  return {
    time: (instant) => (instant ? new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: timezone }).format(new Date(instant)) : 'None'),
    // The value a time input expects.
    timeInput: (instant) => (instant ? new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: timezone }).format(new Date(instant)) : ''),
    today: new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date()),
  };
}

export { Tabs };

export const NoRecord = () => (
  <Panel>
    <Empty title="You have no employee record yet">HR adds it. Your attendance and leave appear here after that.</Empty>
  </Panel>
);

/** Check in and out for today. `me` is the /hr/me resource. */
export function Today({ me, onChange }) {
  const action = useAction();
  const clock = useClock();
  const { checkIn, checkOut, onLeave, holiday, date } = me.today;
  const send = async (path) => {
    if ((await action.run(() => api.post(`/hr/attendance/${path}`))).ok) onChange();
  };
  let text = 'You have not checked in yet.';
  if (checkOut) text = `You worked from ${clock.time(checkIn)} to ${clock.time(checkOut)}.`;
  else if (checkIn) text = `You checked in at ${clock.time(checkIn)}.`;
  else if (holiday) text = `Today is a holiday: ${holiday}.`;
  else if (onLeave) text = 'You are on approved leave today.';
  return (
    <Panel className="mb-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{formatDay(date)}</p>
          <p className="mt-0.5 font-semibold">{text}</p>
        </div>
        {!checkIn && !onLeave && (
          <Button busy={action.busy} onClick={() => send('check-in')}>
            Check in
          </Button>
        )}
        {checkIn && !checkOut && (
          <Button busy={action.busy} onClick={() => send('check-out')}>
            Check out
          </Button>
        )}
      </div>
      <div className="mt-3 empty:hidden">
        <FormError error={action.error} />
      </div>
    </Panel>
  );
}

const REASONS = {
  rejected: { title: 'Reject this request?', submitLabel: 'Reject request' },
  cancelled: { title: 'Withdraw this approval?', submitLabel: 'Withdraw approval' },
};

/** Approve, reject, withdraw and cancel. `kind` is the API path: leaves or corrections. */
function RequestActions({ kind, request, onChange }) {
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
  const decide = (status, note) => api.patch(`/hr/${kind}/${request.id}/decision`, { status, note });
  const run = async (fn) => {
    if ((await action.run(fn)).ok) done();
  };
  const form = REASONS[dialog];
  return (
    <>
      <div className="flex justify-end gap-1">
        {request.canCancel && (
          <Button variant="ghost" onClick={() => setDialog('own')}>
            Cancel
          </Button>
        )}
        {request.canDecide && request.status === 'pending' && (
          <>
            <Button variant="ghost" onClick={() => setDialog('rejected')}>
              Reject
            </Button>
            <Button variant="secondary" busy={action.busy} onClick={() => run(() => decide('approved'))}>
              Approve
            </Button>
          </>
        )}
        {request.canDecide && request.status === 'approved' && kind === 'leaves' && (
          <Button variant="ghost" onClick={() => setDialog('cancelled')}>
            Withdraw
          </Button>
        )}
      </div>
      {!dialog && action.error && <p className="mt-1 max-w-64 text-right text-danger">{action.error.message}</p>}
      {form && (
        <FormModal title={form.title} submitLabel={form.submitLabel} onClose={close} onSubmit={({ note }) => decide(dialog, note)} onDone={done}>
          {(errors) => <Field label="Reason" name="note" hint="The employee sees this." error={errors.note} />}
        </FormModal>
      )}
      {dialog === 'own' && (
        <ConfirmModal title="Cancel this request?" confirmLabel="Cancel request" action={action} onClose={close} onConfirm={() => run(() => api.post(`/hr/${kind}/${request.id}/cancel`))}>
          You can submit a new one afterwards.
        </ConfirmModal>
      )}
    </>
  );
}

/** A page of requests. `columns` and `cells` describe what is specific to the kind. */
export function Requests({ kind, params, empty, version, onChange, columns, cells }) {
  const [page, setPage] = useState(1);
  const requests = useResource(`/hr/${kind}?${query({ ...params, page, v: version })}`);
  const team = params.scope === 'review' && !params.employeeId;
  const changed = () => {
    requests.reload();
    onChange?.();
  };
  return (
    <Panel>
      <Resource of={requests}>
        {(data) =>
          data.items.length === 0 ? (
            <Empty title={empty} />
          ) : (
            <>
              <Table columns={[...(team ? ['Employee'] : []), ...columns, 'Reason', 'Status', 'Actions']}>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    {team && <Cell className="font-medium">{r.employee?.name}</Cell>}
                    {cells(r).map((cell, i) => (
                      <Cell key={columns[i]} className="whitespace-nowrap">
                        {cell}
                      </Cell>
                    ))}
                    <Cell className="min-w-36">{r.reason}</Cell>
                    <Cell>
                      <RequestBadge status={r.status} />
                      {r.note && <span className="mt-1 block max-w-48 text-muted">{r.note}</span>}
                    </Cell>
                    <Cell>
                      <RequestActions kind={kind} request={r} onChange={changed} />
                    </Cell>
                  </tr>
                ))}
              </Table>
              <Pager {...data} onChange={setPage} />
            </>
          )
        }
      </Resource>
    </Panel>
  );
}

export const LeaveRequests = (props) => (
  <Requests {...props} kind="leaves" columns={['Dates', 'Type']} cells={(l) => [
    <>
      {formatPeriod(l)}
      <span className="block text-muted">{l.halfDay ? 'Half a day' : formatDays(l.days)}</span>
    </>,
    LEAVE_TYPES[l.type],
  ]} />
);

export const monthLabel = (month) => new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
export const shiftMonth = (month, by) => {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7);
};
export const MonthPicker = ({ value, onChange, max }) => (
  <div className="flex items-center gap-2">
    <Button variant="secondary" aria-label="Previous month" onClick={() => onChange(shiftMonth(value, -1))}>
      Previous
    </Button>
    <span className="min-w-32 text-center text-sm font-semibold">{monthLabel(value)}</span>
    <Button variant="secondary" aria-label="Next month" disabled={value === max} onClick={() => onChange(shiftMonth(value, 1))}>
      Next
    </Button>
  </div>
);

export const YearPicker = ({ value, onChange }) => (
  <div className="flex items-center gap-2">
    <Button variant="secondary" aria-label="Previous year" onClick={() => onChange(value - 1)}>
      Previous
    </Button>
    <span className="min-w-14 text-center text-sm font-semibold tabular-nums">{value}</span>
    <Button variant="secondary" aria-label="Next year" onClick={() => onChange(value + 1)}>
      Next
    </Button>
  </div>
);

/** One employee's days in a month. onCorrect(day) adds a button to each day that can be corrected. */
export function MonthAttendance({ employeeId, version, onCorrect }) {
  const clock = useClock();
  const [month, setMonth] = useState(clock.today.slice(0, 7));
  const attendance = useResource(`/hr/attendance/month?${query({ month, employeeId, v: version })}`);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <MonthPicker value={month} max={clock.today.slice(0, 7)} onChange={setMonth} />
        {attendance.data && (
          <p className="text-sm text-muted">
            {formatDays(attendance.data.present)} present, {formatHours(attendance.data.minutes)} recorded
          </p>
        )}
      </div>
      <Panel>
        <Resource of={attendance}>
          {({ days }) =>
            days.length === 0 ? (
              <Empty title="Nothing to show for this month" />
            ) : (
              <Table columns={['Date', 'Status', 'In', 'Out', 'Time', ...(onCorrect ? ['Actions'] : [])]}>
                {days.map((d) => (
                  <tr key={d.date} className="tabular-nums">
                    <Cell className="whitespace-nowrap">
                      {new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d.date}T00:00:00Z`))}
                    </Cell>
                    <Cell>
                      <DayBadge day={d} />
                      {d.corrected && <span className="ml-2 text-muted">Corrected</span>}
                    </Cell>
                    <Cell className="whitespace-nowrap">{d.checkIn && clock.time(d.checkIn)}</Cell>
                    <Cell className="whitespace-nowrap">{d.checkOut ? clock.time(d.checkOut) : d.checkIn && 'Not recorded'}</Cell>
                    <Cell className="whitespace-nowrap">{d.minutes !== null && formatHours(d.minutes)}</Cell>
                    {onCorrect && (
                      <Cell className="text-right">
                        {d.state !== 'leave' && (
                          <Button variant="ghost" aria-label={`Correct ${formatDay(d.date)}`} onClick={() => onCorrect(d)}>
                            Correct
                          </Button>
                        )}
                      </Cell>
                    )}
                  </tr>
                ))}
              </Table>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}
