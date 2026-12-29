import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { RecordLink } from '../../components/records.jsx';
import { Button, Cell, Empty, Field, FormModal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { useCan } from '../../lib/store.js';
import { PayrollBadge } from './pay.jsx';
import { monthLabel, useClock } from './shared.jsx';
import { brand } from '../../brand.js';

export default function Payroll() {
  const can = useCan();
  const navigate = useNavigate();
  const { today } = useClock();
  const [page, setPage] = useState(1);
  const [starting, setStarting] = useState(false);
  const payroll = useResource(`/hr/payroll?page=${page}`);
  const thisMonth = today.slice(0, 7);
  return (
    <>
      <PageHeader title="Payroll" description={`One payroll per month. HR prepares it and finance approves it. ${brand.name} does not move money.`}>
        {can('hr.salary') && (
          <Button onClick={() => setStarting(true)}>
            <Plus aria-hidden className="size-4" />
            Start payroll
          </Button>
        )}
      </PageHeader>
      <Panel>
        <Resource of={payroll}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No payroll yet">Set each person’s salary on their employee page, then start the first month.</Empty>
            ) : (
              <>
                <Table columns={['Month', 'Status', 'Employees', 'Gross', 'Deductions', 'Net']}>
                  {data.items.map((p) => (
                    <tr key={p.id} className="tabular-nums">
                      <Cell className="whitespace-nowrap">
                        <RecordLink to={`/app/hr/payroll/${p.id}`}>{monthLabel(p.period)}</RecordLink>
                      </Cell>
                      <Cell>
                        <PayrollBadge status={p.status} />
                      </Cell>
                      <Cell>{p.employees}</Cell>
                      <Cell>{formatMoney(p.gross, p.currency)}</Cell>
                      <Cell>{formatMoney(p.deductions, p.currency)}</Cell>
                      <Cell className="font-medium">{formatMoney(p.net, p.currency)}</Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={setPage} />
              </>
            )
          }
        </Resource>
      </Panel>
      {starting && (
        <FormModal
          title="Start payroll"
          submitLabel="Calculate"
          onClose={() => setStarting(false)}
          onSubmit={({ period }) => api.post('/hr/payroll', { period })}
          onDone={(data) => navigate(`/app/hr/payroll/${data.payroll.id}`)}
        >
          {(errors) => (
            <>
              <Field label="Month" name="period" type="month" max={thisMonth} defaultValue={thisMonth} error={errors.period} />
              <p className="text-sm text-muted">This makes a draft you can check and adjust before sending it for approval.</p>
            </>
          )}
        </FormModal>
      )}
    </>
  );
}
