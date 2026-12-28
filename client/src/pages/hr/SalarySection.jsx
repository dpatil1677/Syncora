import { useState } from 'react';
import { Button, Cell, Empty, Field, FormModal, Panel, Resource, Section, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { useSession } from '../../lib/store.js';
import { PayLineEditor, usePayLines } from './pay.jsx';
import { monthLabel, useClock } from './shared.jsx';

const sum = (lines) => lines.reduce((total, l) => total + l.amount, 0);

function SalaryModal({ employee, current, onClose, onDone }) {
  const { today } = useClock();
  const { currency } = useSession().organization.settings;
  const earnings = usePayLines(current?.earnings ?? [{ name: 'Basic', amount: null }], currency);
  const deductions = usePayLines(current?.deductions ?? [], currency);
  const first = employee.joinedOn.slice(0, 7);
  const save = ({ from }) => api.put(`/hr/salaries/${employee.id}`, { from, earnings: earnings.values, deductions: deductions.values });
  return (
    <FormModal title={current ? 'Change salary' : 'Set salary'} submitLabel="Save salary" onClose={onClose} onSubmit={save} onDone={onDone}>
      {(errors) => (
        <>
          <Field label="From month" name="from" type="month" min={first} defaultValue={current ? today.slice(0, 7) : first} error={errors.from} hint="Earlier months keep the salary they had." />
          <PayLineEditor title="Monthly earnings" addLabel="Add earning" lines={earnings} error={errors.earnings} errorAt={(i, f) => errors[`earnings.${i}.${f}`]} />
          <PayLineEditor title="Monthly deductions" addLabel="Add deduction" lines={deductions} error={errors.deductions} errorAt={(i, f) => errors[`deductions.${i}.${f}`]} />
        </>
      )}
    </FormModal>
  );
}

/** Salary history on the employee page. */
export default function SalarySection({ employee }) {
  const salaries = useResource(`/hr/salaries/${employee.id}`);
  const [open, setOpen] = useState(false);
  const items = salaries.data?.items;
  return (
    <Section
      title="Salary"
      action={
        items && (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {items.length ? 'Change salary' : 'Set salary'}
          </Button>
        )
      }
    >
      <Panel>
        <Resource of={salaries}>
          {() =>
            items.length === 0 ? (
              <Empty title="No salary set">Payroll leaves this person out until there is one.</Empty>
            ) : (
              <Table columns={['From', 'Earnings', 'Deductions', 'Monthly net']}>
                {items.map((v) => (
                  <tr key={v.id} className="align-top tabular-nums">
                    <Cell className="whitespace-nowrap">{monthLabel(v.from)}</Cell>
                    {[v.earnings, v.deductions].map((lines, i) => (
                      <Cell key={i}>
                        {lines.length === 0 && 'None'}
                        {lines.map((l) => (
                          <span key={l.name} className="block whitespace-nowrap">
                            {l.name} {formatMoney(l.amount, v.currency)}
                          </span>
                        ))}
                      </Cell>
                    ))}
                    <Cell className="font-medium whitespace-nowrap">{formatMoney(sum(v.earnings) - sum(v.deductions), v.currency)}</Cell>
                  </tr>
                ))}
              </Table>
            )
          }
        </Resource>
      </Panel>
      {open && (
        <SalaryModal
          employee={employee}
          current={items[0]}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            salaries.reload();
          }}
        />
      )}
    </Section>
  );
}
