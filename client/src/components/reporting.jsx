import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCompact, formatMoney } from '../lib/money.js';
import { useSession } from '../lib/store.js';
import { FilterSelect, Options } from './records.jsx';
import { Alert, Button, Cell, Empty, Panel, Resource, Section, Table } from './ui.jsx';

const iso = (year, month, day) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
const PRESETS = {
  month: ['This month', (y, m) => [iso(y, m, 1), iso(y, m + 1, 0)]],
  quarter: ['Last 3 months', (y, m) => [iso(y, m - 2, 1), iso(y, m + 1, 0)]],
  year: ['Last 12 months', (y, m) => [iso(y, m - 11, 1), iso(y, m + 1, 0)]],
  financial: ['Financial year (April to March)', (y, m) => (m >= 4 ? [iso(y, 4, 1), iso(y + 1, 3, 31)] : [iso(y - 1, 4, 1), iso(y, 3, 31)])],
};
const presetLabels = { ...Object.fromEntries(Object.entries(PRESETS).map(([k, [label]]) => [k, label])), custom: 'Custom dates' };

/** The dates a report covers, in the organization's time zone. Pass the result to PeriodPicker. */
export function usePeriod() {
  const { organization } = useSession();
  const rangeOf = (key) => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: organization.settings.timezone }).format(new Date());
    const [year, month] = today.split('-').map(Number);
    return PRESETS[key][1](year, month);
  };
  const [preset, setPreset] = useState('year');
  const [[from, to], setDates] = useState(() => rangeOf('year'));
  const choose = (key) => {
    setPreset(key);
    if (key !== 'custom') setDates(rangeOf(key));
  };
  const change = (dates) => {
    setPreset('custom');
    setDates(dates);
  };
  return { from, to, complete: Boolean(from && to), preset, choose, change };
}

const dateClass = 'control';
const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
export const PeriodPicker = ({ period: { from, to, preset, choose, change } }) => (
  <>
    <FilterSelect label="Period" value={preset} onChange={choose}>
      <Options of={presetLabels} />
    </FilterSelect>
    <input type="date" aria-label="From" value={from} max={to} onChange={(e) => change([e.target.value, to])} className={dateClass} />
    <input type="date" aria-label="To" value={to} min={from} onChange={(e) => change([from, e.target.value])} className={dateClass} />
  </>
);

/** Shows a report, or why its period was refused. */
export const ReportResource = ({ of, children }) =>
  of.data && of.error ? <Alert>{Object.values(of.error.fields)[0] ?? of.error.message}</Alert> : <Resource of={of}>{children}</Resource>;

export const moneyList = (rows) => (rows.length ? rows.map((r) => formatMoney(r.amount, r.currency)).join(' + ') : 'None yet');
export const amountIn = (rows, currency) => rows.find((r) => r.currency === currency)?.amount ?? 0;

export function Figure({ label, value, note }) {
  return (
    <div className="-mr-px -mb-px border-r border-b border-line p-5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd>
        <span className="mt-1 block text-2xl font-semibold break-words">{value}</span>
        <span className="mt-1 block text-sm text-muted">{note}</span>
      </dd>
    </div>
  );
}

const monthName = (month, style) =>
  new Intl.DateTimeFormat(undefined, { month: style, year: style === 'short' ? '2-digit' : 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

/** Axis steps people can read: 1, 2, 2.5 or 5 times a power of ten, with at most five intervals. */
function roundTicks(max) {
  if (!(max > 0)) return [0];
  const power = 10 ** Math.floor(Math.log10(max / 5));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n * 5 >= max);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

function ChartTooltip({ active, payload, currency, series, count }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm shadow-raised">
      <p className="mb-1 text-muted">{monthName(row.month, 'long')}</p>
      {series.map((s) => (
        <p key={s.key} className="flex items-center gap-2">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
          <span className="font-semibold tabular-nums">{formatMoney(row[s.key], currency)}</span>
          <span className="text-muted">{s.label}</span>
        </p>
      ))}
      {count && (
        <p className="text-muted">
          {count.label}: {row[count.key]}
        </p>
      )}
    </div>
  );
}

/**
 * Money per month as bars or as a table, one currency at a time because amounts in different
 * currencies cannot share an axis. `rowOf(month, currency)` returns the values by series key.
 */
export function MonthlyMoney({ title, emptyTitle, months, currencies, series, count, rowOf }) {
  const [chosen, setChosen] = useState(null);
  const [asTable, setAsTable] = useState(false);
  const currency = currencies.includes(chosen) ? chosen : currencies[0];
  const rows = currency ? months.map((m) => ({ month: m.month, ...rowOf(m, currency) })) : [];
  const ticks = roundTicks(Math.max(0, ...rows.flatMap((r) => series.map((s) => r[s.key]))));
  return (
    <Section
      title={title}
      action={
        currency && (
          <div className="flex gap-2">
            {currencies.length > 1 && (
              <FilterSelect label="Currency" value={currency} onChange={setChosen}>
                <Options of={Object.fromEntries(currencies.map((c) => [c, c]))} />
              </FilterSelect>
            )}
            <Button variant="secondary" onClick={() => setAsTable(!asTable)}>
              {asTable ? 'Show chart' : 'Show table'}
            </Button>
          </div>
        )
      }
    >
      <Panel>
        {!currency && <Empty title={emptyTitle} />}
        {currency && asTable && (
          <Table columns={['Month', ...(count ? [count.label] : []), ...series.map((s) => s.label)]}>
            {rows.map((r) => (
              <tr key={r.month} className="tabular-nums">
                <Cell>{monthName(r.month, 'long')}</Cell>
                {count && <Cell>{r[count.key]}</Cell>}
                {series.map((s) => (
                  <Cell key={s.key}>{formatMoney(r[s.key], currency)}</Cell>
                ))}
              </tr>
            ))}
          </Table>
        )}
        {currency && !asTable && (
          <div className="h-72 p-4 pl-1 text-xs">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--color-line)" />
                <XAxis dataKey="month" tickFormatter={(m) => monthName(m, 'short')} tickLine={false} axisLine={{ stroke: 'var(--color-line)' }} tick={{ fill: 'var(--color-muted)' }} minTickGap={12} />
                <YAxis ticks={ticks} domain={[0, ticks.at(-1)]} tickFormatter={(v) => formatCompact(v, currency)} tickLine={false} axisLine={false} tick={{ fill: 'var(--color-muted)' }} width={64} />
                <Tooltip content={<ChartTooltip currency={currency} series={series} count={count} />} cursor={{ fill: 'var(--color-paper)' }} />
                {series.length > 1 && (
                  <Legend verticalAlign="top" align="left" height={32} itemSorter={null} iconType="square" iconSize={10} formatter={(label) => <span className="text-muted">{label}</span>} />
                )}
                {series.map((s) => (
                  <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={series.length > 1 ? 16 : 28} isAnimationActive={!stillness.matches} animationDuration={600} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>
    </Section>
  );
}
