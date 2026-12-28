import { useState } from 'react';
import { FilterSelect, Options, RecordLink, SearchBox } from '../../components/records.jsx';
import { ExportButton } from '../../components/ExportButton.jsx';
import { Cell, Empty, PageHeader, Pager, Panel, Resource, Table } from '../../components/ui.jsx';
import { formatDate, query, useDebounced, useResource } from '../../lib/hooks.js';
import { formatMoney } from '../../lib/money.js';
import { InvoiceBadge } from './shared.jsx';

/** `canOpen: false` on an item shows it without a link, as in a customer's history. */
export function InvoiceTable({ items, showProject = false }) {
  return (
    <Table columns={['Number', ...(showProject ? ['Customer', 'Project'] : []), 'Status', 'Total', 'Balance', 'Due']}>
      {items.map((i) => {
        const name = i.number ?? 'Draft';
        return (
          <tr key={i.id} className="tabular-nums">
            <Cell className="whitespace-nowrap">{i.canOpen === false ? name : <RecordLink to={`/app/erp/invoices/${i.id}`}>{name}</RecordLink>}</Cell>
            {showProject && (
              <>
                <Cell>{i.customer?.name}</Cell>
                <Cell>{i.project && <RecordLink to={`/app/erp/projects/${i.project.id}`}>{i.project.name}</RecordLink>}</Cell>
              </>
            )}
            <Cell>
              <InvoiceBadge state={i.state} />
            </Cell>
            <Cell>{formatMoney(i.total, i.currency)}</Cell>
            <Cell>{formatMoney(i.balance, i.currency)}</Cell>
            <Cell className="whitespace-nowrap">{formatDate(i.dueDate, 'UTC')}</Cell>
          </tr>
        );
      })}
    </Table>
  );
}

const FILTERS = { '': 'All invoices', outstanding: 'Outstanding', overdue: 'Overdue', paid: 'Paid', draft: 'Drafts', void: 'Void' };

export default function Invoices() {
  const [text, setText] = useState('');
  const [filter, setFilter] = useState({ state: '', page: 1 });
  const q = useDebounced(text);
  const invoices = useResource(`/erp/invoices?${query({ q, ...filter })}`);
  return (
    <>
      <PageHeader title="Invoices" description="Create an invoice from its project." />
      <div className="mb-4 flex flex-wrap gap-3">
        <SearchBox
          label="Search number or customer"
          value={text}
          onChange={(value) => {
            setText(value);
            setFilter((f) => ({ ...f, page: 1 }));
          }}
        />
        <FilterSelect label="Status" value={filter.state} onChange={(state) => setFilter({ state, page: 1 })}>
          <Options of={FILTERS} />
        </FilterSelect>
        <ExportButton path="/erp/invoices" filters={{ q, ...filter }} name="invoices" />
      </div>
      <Panel>
        <Resource of={invoices}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty title="No invoices here" />
            ) : (
              <>
                <InvoiceTable items={data.items} showProject />
                <Pager {...data} onChange={(page) => setFilter((f) => ({ ...f, page }))} />
              </>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}
