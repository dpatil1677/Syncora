import { useState } from 'react';
import { Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Section, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useResource } from '../../lib/hooks.js';
import { DayBadge, formatDay, formatHours, MonthAttendance, NoRecord, Requests, Tabs, Today, useClock } from './shared.jsx';

function CorrectionModal({ day, onClose, onDone }) {
  const clock = useClock();
  return (
    <FormModal title={`Correct ${formatDay(day.date)}`} submitLabel="Ask for approval" onClose={onClose} onSubmit={(values) => api.post('/hr/corrections', { ...values, date: day.date })} onDone={onDone}>
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Checked in" name="checkIn" type="time" defaultValue={clock.timeInput(day.checkIn)} error={errors.checkIn} />
            <Field label="Checked out" name="checkOut" type="time" defaultValue={clock.timeInput(day.checkOut)} error={errors.checkOut} hint="A time before check-in counts as the next morning." />
          </div>
          <Field label="Reason" name="reason" error={errors.reason ?? errors.date} />
        </>
      )}
    </FormModal>
  );
}

function Corrections(props) {
  const clock = useClock();
  return <Requests {...props} kind="corrections" columns={['Date', 'Times']} cells={(c) => [formatDay(c.date), `${clock.time(c.checkIn)} to ${c.checkOut ? clock.time(c.checkOut) : 'not finished'}`]} />;
}

function Mine({ version, onChange }) {
  const [day, setDay] = useState(null);
  return (
    <>
      <MonthAttendance version={version} onCorrect={setDay} />
      <Section title="Your correction requests">
        <Corrections params={{ scope: 'mine' }} version={version} empty="No correction requests" onChange={onChange} />
      </Section>
      {day && (
        <CorrectionModal
          day={day}
          onClose={() => setDay(null)}
          onDone={() => {
            setDay(null);
            onChange();
          }}
        />
      )}
    </>
  );
}

function Team({ version, onChange }) {
  const clock = useClock();
  const [date, setDate] = useState(clock.today);
  const [page, setPage] = useState(1);
  const team = useResource(date ? `/hr/attendance/day?date=${date}&page=${page}&v=${version}` : null);
  return (
    <>
      <div className="mb-3">
        <input
          type="date"
          aria-label="Day"
          value={date}
          max={clock.today}
          onChange={(e) => {
            setDate(e.target.value);
            setPage(1);
          }}
          className="control"
        />
      </div>
      <Panel>
        <Resource of={team}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="Nobody was employed on this day" />
            ) : (
              <>
                <Table columns={['Employee', 'Status', 'In', 'Out', 'Time']}>
                  {data.items.map((d) => (
                    <tr key={d.employee.id} className="tabular-nums">
                      <Cell className="min-w-40">
                        <span className="font-medium">{d.employee.name}</span>
                        <span className="block text-muted">{d.employee.designation}</span>
                      </Cell>
                      <Cell>
                        <DayBadge day={d} />
                      </Cell>
                      <Cell className="whitespace-nowrap">{d.checkIn && clock.time(d.checkIn)}</Cell>
                      <Cell className="whitespace-nowrap">{d.checkOut ? clock.time(d.checkOut) : d.checkIn && 'Not recorded'}</Cell>
                      <Cell className="whitespace-nowrap">{d.minutes !== null && formatHours(d.minutes)}</Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={setPage} />
              </>
            )
          }
        </Resource>
      </Panel>
      <Section title="Corrections to decide">
        <Corrections params={{ scope: 'review', status: 'pending' }} version={version} empty="Nothing to decide" onChange={onChange} />
      </Section>
    </>
  );
}

export default function Attendance() {
  const me = useResource('/hr/me');
  const [tab, setTab] = useState(null);
  const [version, setVersion] = useState(0);
  const changed = () => {
    setVersion((v) => v + 1);
    me.reload();
  };
  return (
    <>
      <PageHeader title="Attendance" description="Working hours by day. Corrections need approval." />
      <Resource of={me}>
        {(data) => {
          const shown = tab ?? (data.canReview ? 'team' : 'mine');
          return (
            <>
              {data.employee?.status === 'active' && <Today me={data} onChange={changed} />}
              {data.canReview && data.employee && <Tabs label="Whose attendance" value={shown} onChange={setTab} of={{ team: 'Team', mine: 'Mine' }} />}
              {shown === 'team' && <Team version={version} onChange={changed} />}
              {shown === 'mine' && (data.employee ? <Mine version={version} onChange={changed} /> : <NoRecord />)}
            </>
          );
        }}
      </Resource>
    </>
  );
}
