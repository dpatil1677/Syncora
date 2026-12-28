import { useState } from 'react';
import { RecordLink } from '../../components/records.jsx';
import { ExportButton } from '../../components/ExportButton.jsx';
import { Badge, Cell, Empty, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { formatDate, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { PAYMENT_METHODS } from './shared.jsx';

export default function Payments() {
  const [page, setPage] = useState(1);
  const payments = useResource(`/erp/payments?page=${page}`);
  return (
    <>
      <PageHeader title="Payments" description="Money received, newest first. Record a payment on its invoice.">
        <ExportButton path="/erp/payments" name="payments" />
      </PageHeader>
      <Panel>
        <Resource of={payments}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No payments yet" />
            ) : (
              <>
                <Table columns={['Received', 'Customer', 'Invoice', 'Amount', 'Method', 'Reference']}>
                  {data.items.map((p) => (
                    <tr key={p.id} className="tabular-nums">
                      <Cell className="whitespace-nowrap">{formatDate(p.receivedOn, 'UTC')}</Cell>
                      <Cell>{p.invoice?.customer}</Cell>
                      <Cell>{p.invoice && <RecordLink to={`/app/erp/invoices/${p.invoice.id}`}>{p.invoice.number}</RecordLink>}</Cell>
                      <Cell className="whitespace-nowrap">
                        <span className={p.reversed ? 'text-muted line-through' : undefined}>{formatMoney(p.amount, p.currency)}</span> {p.reversed && <Badge tone="bad">Reversed</Badge>}
                      </Cell>
                      <Cell>{PAYMENT_METHODS[p.method]}</Cell>
                      <Cell>{p.reference}</Cell>
                    </tr>
                  ))}
                </Table>
                <Pager {...data} onChange={setPage} />
              </>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}
