import { useState } from 'react';
import { Figure, moneyList, MonthlyMoney, PeriodPicker, ReportResource, usePeriod } from '../../components/reporting.jsx';
import { Cell, Empty, PageHeader, Panel, Section, Table } from '../../components/ui.jsx';
import { query, useResource } from '../../lib/hooks.js';
import { FilterSelect, useOwners } from './shared.jsx';

const percent = (value) => (value === null ? 'None yet' : `${value}%`);

function Report({ report }) {
  const { leads, deals, pipeline, months, sources, team } = report;
  return (
    <>
      <Panel className="overflow-hidden">
        <dl className="grid sm:grid-cols-2 lg:grid-cols-3">
          <Figure label="Value won" value={moneyList(deals.wonValue)} note={`${deals.won} ${deals.won === 1 ? 'deal' : 'deals'} won`} />
          <Figure label="Average deal won" value={moneyList(deals.averageWon)} note="Per won deal" />
          <Figure label="Win rate" value={percent(deals.winRate)} note={`${deals.won} won, ${deals.lost} lost`} />
          <Figure label="Lead conversion" value={percent(leads.conversionRate)} note={`${leads.converted} of ${leads.added} new leads became deals`} />
          <Figure label="Open pipeline today" value={moneyList(pipeline.value)} note={`${pipeline.open} open ${pipeline.open === 1 ? 'deal' : 'deals'}`} />
          <Figure label="Expected from pipeline" value={moneyList(pipeline.expected)} note="Value multiplied by chance of winning" />
        </dl>
      </Panel>
      <MonthlyMoney
        title="Value won by month"
        emptyTitle="No deals won in this period"
        months={months}
        currencies={deals.wonValue.map((v) => v.currency)}
        series={[{ key: 'value', label: 'Value won', color: 'var(--color-series)' }]}
        count={{ key: 'won', label: 'Deals won' }}
        rowOf={({ wonValue }, currency) => {
          const own = wonValue.find((v) => v.currency === currency);
          return { value: own?.amount ?? 0, won: own?.count ?? 0 };
        }}
      />
      <Section title="By person">
        <Panel>
          {team.length === 0 ? (
            <Empty title="No activity in this period" />
          ) : (
            <Table columns={['Name', 'New leads', 'Won', 'Lost', 'Win rate', 'Value won']}>
              {team.map((t) => (
                <tr key={t.id} className="tabular-nums">
                  <Cell className="font-medium">{t.name}</Cell>
                  <Cell>{t.leads}</Cell>
                  <Cell>{t.won}</Cell>
                  <Cell>{t.lost}</Cell>
                  <Cell>{percent(t.winRate)}</Cell>
                  <Cell>{moneyList(t.wonValue)}</Cell>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </Section>
      <Section title="By lead source">
        <Panel>
          {sources.length === 0 ? (
            <Empty title="No new leads in this period" />
          ) : (
            <Table columns={['Source', 'New leads', 'Became deals', 'Conversion']}>
              {sources.map((x) => (
                <tr key={x.source} className="tabular-nums">
                  <Cell className="font-medium">{x.source || 'Not recorded'}</Cell>
                  <Cell>{x.leads}</Cell>
                  <Cell>{x.converted}</Cell>
                  <Cell>{percent(x.conversionRate)}</Cell>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </Section>
    </>
  );
}

export default function Reports() {
  const owners = useOwners();
  const [ownerId, setOwnerId] = useState('');
  const period = usePeriod();
  const { from, to } = period;
  const report = useResource(period.complete ? `/crm/reports/sales?${query({ from, to, ownerId })}` : null);
  return (
    <>
      <PageHeader title="Sales report" description={owners.length > 0 ? 'Leads by the day they were added, and deals by the day they closed.' : 'Your own leads and deals.'} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <PeriodPicker period={period} />
        {owners.length > 0 && (
          <FilterSelect label="Person" value={ownerId} onChange={setOwnerId}>
            <option value="">Whole team</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </FilterSelect>
        )}
      </div>
      <ReportResource of={report}>{(data) => <Report report={data} />}</ReportResource>
    </>
  );
}
