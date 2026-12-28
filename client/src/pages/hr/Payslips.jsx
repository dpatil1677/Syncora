import { Download } from 'lucide-react';
import { useState } from 'react';
import { downloadPdf } from '../../components/line-items.jsx';
import { Alert, Button, Cell, Empty, Modal, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { useAction, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { SlipBreakdown } from './pay.jsx';
import { monthLabel } from './shared.jsx';

/** The employee's own salary slips. */
export default function Payslips() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const slips = useResource(`/hr/payslips?page=${page}`);
  const action = useAction();
  const download = (p) => action.run(() => downloadPdf(`/hr/payslips/${p.id}/pdf`, `Salary-slip-${p.period}-${p.employee.code}`));
  return (
    <>
      <PageHeader title="Salary slips" description="Only you and the people who handle payroll can see these." />
      <div className="mb-4 empty:hidden">{action.error && <Alert>{action.error.message}</Alert>}</div>
      <Panel>
        <Resource of={slips}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No salary slips yet">A slip appears here when a month’s payroll is approved.</Empty>
            ) : (
              <>
                <Table columns={['Month', 'Gross', 'Deductions', 'Net pay', 'Actions']}>
                  {data.items.map((p) => (
                    <tr key={p.id} className="tabular-nums">
                      <Cell className="font-medium whitespace-nowrap">{monthLabel(p.period)}</Cell>
                      <Cell>{formatMoney(p.gross, p.currency)}</Cell>
                      <Cell>{formatMoney(p.totalDeductions, p.currency)}</Cell>
                      <Cell className="font-medium">{formatMoney(p.net, p.currency)}</Cell>
                      <Cell>
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" aria-label={`View ${monthLabel(p.period)}`} onClick={() => setOpen(p)}>
                            View
                          </Button>
                          <Button variant="secondary" disabled={action.busy} aria-label={`Download ${monthLabel(p.period)}`} onClick={() => download(p)}>
                            <Download aria-hidden className="size-4" />
                            PDF
                          </Button>
                        </div>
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
      {open && (
        <Modal title={monthLabel(open.period)} onClose={() => setOpen(null)}>
          <SlipBreakdown slip={open} />
        </Modal>
      )}
    </>
  );
}
