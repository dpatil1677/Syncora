import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Cell, ConfirmModal, Empty, Field, FormError, FormModal, Panel, Resource, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formValues, useAction, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { toDays } from './LeaveBalances.jsx';
import { formatDay, LEAVE_TYPES, useClock, YearPicker } from './shared.jsx';

const weekdayName = (date) => new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The company's holidays in a year. HR can change them. */
export function Holidays({ onChange }) {
  const manages = useCan()('hr.manage');
  const { today } = useClock();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const holidays = useResource(`/hr/holidays?year=${year}`);
  const action = useAction();
  const close = () => {
    setRemoving(null);
    action.clear();
  };
  const changed = () => {
    holidays.reload();
    onChange();
  };
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <YearPicker value={year} onChange={setYear} />
        {manages && (
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            Add holiday
          </Button>
        )}
      </div>
      <Panel>
        <Resource of={holidays}>
          {({ items }) =>
            items.length === 0 ? (
              <Empty title={`No holidays in ${year}`} />
            ) : (
              <Table columns={['Date', 'Day', 'Holiday', ...(manages ? ['Actions'] : [])]}>
                {items.map((h) => (
                  <tr key={h.id}>
                    <Cell className="whitespace-nowrap tabular-nums">{formatDay(h.date)}</Cell>
                    <Cell>{weekdayName(h.date)}</Cell>
                    <Cell className="font-medium">{h.name}</Cell>
                    {manages && (
                      <Cell className="text-right">
                        <Button variant="ghost" aria-label={`Remove ${h.name}`} onClick={() => setRemoving(h)}>
                          Remove
                        </Button>
                      </Cell>
                    )}
                  </tr>
                ))}
              </Table>
            )
          }
        </Resource>
      </Panel>
      {adding && (
        <FormModal
          title="Add a holiday"
          submitLabel="Add holiday"
          onClose={() => setAdding(false)}
          onSubmit={(values) => api.post('/hr/holidays', values)}
          onDone={(data) => {
            setAdding(false);
            setYear(Number(data.holiday.date.slice(0, 4)));
            changed();
          }}
        >
          {(errors) => (
            <>
              <Field label="Name" name="name" error={errors.name} />
              <Field label="Date" name="date" type="date" defaultValue={year === Number(today.slice(0, 4)) ? today : `${year}-01-01`} error={errors.date} />
              <p className="text-sm text-muted">Everyone is off that day with full pay. Leave that already covers it uses one day less.</p>
            </>
          )}
        </FormModal>
      )}
      {removing && (
        <ConfirmModal
          title={`Remove ${removing.name}?`}
          confirmLabel="Remove holiday"
          action={action}
          onClose={close}
          onConfirm={async () => {
            if (!(await action.run(() => api.delete(`/hr/holidays/${removing.id}`))).ok) return;
            close();
            changed();
          }}
        >
          {formatDay(removing.date)} becomes an ordinary day again. Leave that covers it is counted again, and those employees are told.
        </ConfirmModal>
      )}
    </>
  );
}

/** Yearly allowances for the whole company. */
export function Allowances({ onChange }) {
  const policy = useResource('/hr/leave-policy');
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const submit = async (event) => {
    setSaved(false);
    const values = Object.fromEntries(Object.entries(formValues(event)).map(([type, text]) => [type, toDays(text)]));
    if (!(await action.run(() => api.put('/hr/leave-policy', values))).ok) return;
    setSaved(true);
    onChange();
  };
  return (
    <Panel className="p-5 sm:p-6">
      <Resource of={policy}>
        {({ allowances }) => (
          <form onSubmit={submit} noValidate className="space-y-5">
            <FormError error={action.error} />
            {saved && <Alert tone="info">Allowances saved.</Alert>}
            <p className="max-w-prose text-sm text-muted">
              Days each person gets per calendar year. Leave a field empty for no limit. Someone who joins during a year gets a share for the months they are there. Adjust one person’s days on their employee page.
            </p>
            <div className="grid gap-5 sm:grid-cols-3">
              {Object.entries(allowances).map(([type, days]) => (
                <Field key={type} label={`${LEAVE_TYPES[type]} leave (days)`} name={type} inputMode="decimal" defaultValue={days ?? ''} error={action.fields[type]} />
              ))}
            </div>
            <Button type="submit" busy={action.busy}>
              Save allowances
            </Button>
          </form>
        )}
      </Resource>
    </Panel>
  );
}
