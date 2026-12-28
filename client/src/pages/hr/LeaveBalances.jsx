import { useState } from 'react';
import { Button, Cell, Field, FormModal, Panel, Resource, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { query, useResource } from '../../lib/hooks.js';
import { formatDays, LEAVE_TYPES, useClock, YearPicker } from './shared.jsx';

/** The number typed, null when empty, or the text itself so that the API can reject it. */
export const toDays = (text) => {
  if (text.trim() === '') return null;
  return Number.isNaN(Number(text)) ? text : Number(text);
};

function AdjustModal({ employee, year, item, onClose, onDone }) {
  const save = ({ days, reason }) => api.put(`/hr/balances/${employee.id}`, { year, type: item.type, days: toDays(days), reason });
  return (
    <FormModal title={`Adjust ${LEAVE_TYPES[item.type].toLowerCase()} leave for ${year}`} submitLabel="Save adjustment" onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <p className="text-sm text-muted">Changes how many days {employee.name} gets this year, for example for days carried over.</p>
          <Field label="Days to add" name="days" inputMode="text" defaultValue={item.adjustment} hint="Use a minus sign to take days away, or 0 to clear." error={errors.days} />
          <Field label="Reason" name="reason" defaultValue={item.adjustmentReason} hint="The employee sees this." error={errors.reason} />
        </>
      )}
    </FormModal>
  );
}

/** A year of leave allowances and use: the caller's own, or that of `employee`, whose days can then be adjusted. */
export default function LeaveBalances({ employee, version }) {
  const { today } = useClock();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [adjusting, setAdjusting] = useState(null);
  const balance = useResource(`/hr/balances?${query({ year, employeeId: employee?.id, v: version })}`);
  return (
    <>
      <div className="mb-3">
        <YearPicker value={year} onChange={setYear} />
      </div>
      <Panel>
        <Resource of={balance}>
          {({ items }) => (
            <Table columns={['Type', 'Allowance', 'Taken or approved', 'Awaiting decision', 'Left', ...(employee ? ['Actions'] : [])]}>
              {items.map((b) => (
                <tr key={b.type} className="tabular-nums">
                  <Cell className="font-medium">{LEAVE_TYPES[b.type]}</Cell>
                  <Cell>
                    {b.allowance === null ? 'No limit' : formatDays(b.allowance + b.adjustment)}
                    {b.allowance !== null && b.adjustment !== 0 && (
                      <span className="block text-muted">
                        {b.adjustment > 0 ? `${b.adjustment} added` : `${-b.adjustment} removed`}: {b.adjustmentReason}
                      </span>
                    )}
                  </Cell>
                  <Cell>{formatDays(b.taken)}</Cell>
                  <Cell>{formatDays(b.pending)}</Cell>
                  <Cell className={b.left < 0 ? 'font-medium text-danger' : 'font-medium'}>{b.left !== null && formatDays(b.left)}</Cell>
                  {employee && (
                    <Cell className="text-right">
                      {b.allowance !== null && (
                        <Button variant="ghost" aria-label={`Adjust ${LEAVE_TYPES[b.type].toLowerCase()} leave`} onClick={() => setAdjusting(b)}>
                          Adjust
                        </Button>
                      )}
                    </Cell>
                  )}
                </tr>
              ))}
            </Table>
          )}
        </Resource>
      </Panel>
      {adjusting && (
        <AdjustModal
          employee={employee}
          year={year}
          item={adjusting}
          onClose={() => setAdjusting(null)}
          onDone={() => {
            setAdjusting(null);
            balance.reload();
          }}
        />
      )}
    </>
  );
}
