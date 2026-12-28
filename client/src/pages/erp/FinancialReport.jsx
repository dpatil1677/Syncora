import { RecordLink } from '../../components/records.jsx';
import { amountIn, Figure, moneyList, MonthlyMoney, PeriodPicker, ReportResource, usePeriod } from '../../components/reporting.jsx';
import { Cell, Empty, PageHeader, Panel, Section, Table } from '../../components/ui.jsx';
import { query, useResource } from '../../lib/hooks.js';
import { useCan } from '../../lib/store.js';
import { ALL_EXPENSE_CATEGORIES } from './shared.jsx';

const SERIES = [
  { key: 'invoiced', label: 'Invoiced', color: 'var(--color-series)' },
  { key: 'collected', label: 'Collected', color: 'var(--color-series-2)' },
  { key: 'expenses', label: 'Expenses', color: 'var(--color-series-3)' },
];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const amounts = (rows) => (rows.length ? moneyList(rows) : 'None');

function Report({ report: { invoiced, collected, expenses, margin, outstanding, months, categories, projects, generalCosts } }) {
  const can = useCan();
  const opens = can('erp.projects.all') || can('erp.billing');
  const currencies = [...new Set([invoiced, collected, expenses].flatMap((x) => x.total.map((t) => t.currency)))].sort();
  return (
    <>
      <Panel className="overflow-hidden">
        <dl className="grid sm:grid-cols-2 lg:grid-cols-3">
          <Figure label="Invoiced" value={moneyList(invoiced.total)} note={`${plural(invoiced.count, 'invoice')}, including tax`} />
          <Figure label="Collected" value={moneyList(collected.total)} note={`${plural(collected.count, 'payment')} received`} />
          <Figure label="Expenses" value={moneyList(expenses.total)} note={`${plural(expenses.count, 'approved expense')}`} />
          <Figure label="Invoiced before tax" value={moneyList(invoiced.beforeTax)} note="What margins are based on" />
          <Figure label="Estimated margin" value={moneyList(margin)} note="Invoiced before tax, minus expenses" />
          <Figure label="Outstanding today" value={moneyList(outstanding.total)} note={`${plural(outstanding.count, 'unpaid invoice')}, from any period`} />
        </dl>
      </Panel>
      <MonthlyMoney
        title="By month"
        emptyTitle="Nothing invoiced, collected or spent in this period"
        months={months}
        currencies={currencies}
        series={SERIES}
        rowOf={(m, currency) => Object.fromEntries(SERIES.map(({ key }) => [key, amountIn(m[key], currency)]))}
      />
      <Section title="By project">
        <Panel>
          {projects.length === 0 && generalCosts.length === 0 ? (
            <Empty title="No project was billed or had costs in this period" />
          ) : (
            <Table columns={['Project', 'Invoiced before tax', 'Costs', 'Contribution']}>
              {projects.map((p) => (
                <tr key={p.id} className="tabular-nums">
                  <Cell className="min-w-40">
                    {opens ? <RecordLink to={`/app/erp/projects/${p.id}`}>{p.name}</RecordLink> : p.name}
                    <span className="block text-muted">{p.number}</span>
                  </Cell>
                  <Cell>{amounts(p.invoiced)}</Cell>
                  <Cell>{amounts(p.costs)}</Cell>
                  <Cell className="font-medium">{amounts(p.contribution)}</Cell>
                </tr>
              ))}
              {generalCosts.length > 0 && (
                <tr className="tabular-nums">
                  <Cell>General business costs</Cell>
                  <Cell>None</Cell>
                  <Cell>{amounts(generalCosts)}</Cell>
                  <Cell className="font-medium">{amounts(generalCosts.map((c) => ({ ...c, amount: -c.amount })))}</Cell>
                </tr>
              )}
            </Table>
          )}
        </Panel>
      </Section>
      <Section title="By expense category">
        <Panel>
          {categories.length === 0 ? (
            <Empty title="No approved expenses in this period" />
          ) : (
            <Table columns={['Category', 'Expenses', 'Amount']}>
              {categories.map((c) => (
                <tr key={c.category} className="tabular-nums">
                  <Cell className="font-medium">{ALL_EXPENSE_CATEGORIES[c.category]}</Cell>
                  <Cell>{c.count}</Cell>
                  <Cell>{amounts(c.total)}</Cell>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </Section>
    </>
  );
}

export default function FinancialReport() {
  const period = usePeriod();
  const { from, to } = period;
  const report = useResource(period.complete ? `/erp/reports/financial?${query({ from, to })}` : null);
  return (
    <>
      <PageHeader title="Financial report" description="Operational figures from your invoices, payments and expenses. Not an accounting statement." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <PeriodPicker period={period} />
      </div>
      <ReportResource of={report}>{(data) => <Report report={data} />}</ReportResource>
    </>
  );
}
