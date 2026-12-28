import { useState } from 'react';
import { Cell, Empty, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { formatDate, query, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { FilterSelect, Options, QUOTATION_STATUSES, QuotationBadge, RecordLink } from './shared.jsx';

export function QuotationTable({ items, showDeal = false }) {
  const columns = ['Number', ...(showDeal ? ['For', 'Deal'] : []), 'Status', 'Total', 'Valid until'];
  return (
    <Table columns={columns}>
      {items.map((q) => (
        <tr key={q.id}>
          <Cell>
            <RecordLink to={`/app/crm/quotations/${q.id}`}>{q.number}</RecordLink>
          </Cell>
          {showDeal && (
            <>
              <Cell>{q.recipient}</Cell>
              <Cell>{q.deal && <RecordLink to={`/app/crm/deals/${q.deal.id}`}>{q.deal.title}</RecordLink>}</Cell>
            </>
          )}
          <Cell>
            <QuotationBadge quotation={q} />
          </Cell>
          <Cell className="tabular-nums">{formatMoney(q.total, q.currency)}</Cell>
          <Cell className="whitespace-nowrap">{formatDate(q.validUntil, 'UTC')}</Cell>
        </tr>
      ))}
    </Table>
  );
}

export default function Quotations() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const quotations = useResource(`/crm/quotations?${query({ status, page })}`);
  return (
    <>
      <PageHeader title="Quotations" description="Create a quotation from its deal." />
      <div className="mb-4">
        <FilterSelect
          label="Status"
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        >
          <option value="">Any status</option>
          <Options of={QUOTATION_STATUSES} />
        </FilterSelect>
      </div>
      <Panel>
        <Resource of={quotations}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title={status ? 'No quotations with this status' : 'No quotations yet'} />
            ) : (
              <>
                <QuotationTable items={data.items} showDeal />
                <Pager {...data} onChange={setPage} />
              </>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}
