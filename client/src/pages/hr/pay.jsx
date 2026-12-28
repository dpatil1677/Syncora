import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Field } from '../../components/ui.jsx';
import { formatMoney, toInput, toMinor } from '../../lib/money.js';

const PAYROLL_STATUSES = { draft: 'Draft', submitted: 'Awaiting approval', approved: 'Approved' };
export const PayrollBadge = ({ status }) => <Badge tone={status === 'approved' ? 'good' : 'neutral'}>{PAYROLL_STATUSES[status]}</Badge>;

let nextKey = 0;
/** Editable rows of a name and an amount. `values` is what the API expects. */
export function usePayLines(initial, currency) {
  const blank = () => ({ key: (nextKey += 1), name: '', amount: '' });
  const [rows, setRows] = useState(() => initial.map((l) => ({ ...blank(), name: l.name, amount: toInput(l.amount, currency) })));
  return {
    rows,
    currency,
    add: () => setRows((list) => [...list, blank()]),
    remove: (key) => setRows((list) => list.filter((r) => r.key !== key)),
    change: (key, field, value) => setRows((list) => list.map((r) => (r.key === key ? { ...r, [field]: value } : r))),
    values: rows.map((r) => ({ name: r.name, amount: toMinor(r.amount, currency) ?? 0 })),
  };
}

/** `errorAt(index, field)` gives the message for one input. */
export function PayLineEditor({ title, addLabel, lines, errorAt, error }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{title}</legend>
      {error && <p className="mb-2 text-sm text-danger">{error}</p>}
      <div className="space-y-2">
        {lines.rows.map((r, i) => (
          <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem_auto]">
            <Field className="col-span-2 sm:col-span-1" label="Name" value={r.name} onChange={(e) => lines.change(r.key, 'name', e.target.value)} error={errorAt(i, 'name')} />
            <Field label={`Amount (${lines.currency})`} inputMode="decimal" value={r.amount} onChange={(e) => lines.change(r.key, 'amount', e.target.value)} error={errorAt(i, 'amount')} />
            <Button variant="ghost" className="mt-6.5 px-3" aria-label={`Remove ${r.name || 'line'}`} onClick={() => lines.remove(r.key)}>
              <Trash2 aria-hidden className="size-4" />
            </Button>
          </div>
        ))}
      </div>
      <Button variant="ghost" className="mt-1 px-2" onClick={lines.add}>
        <Plus aria-hidden className="size-4" />
        {addLabel}
      </Button>
    </fieldset>
  );
}

const Lines = ({ title, lines, total, currency }) => (
  <div>
    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
    <dl className="space-y-1.5 text-sm tabular-nums">
      {lines.map((l, i) => (
        <div key={i} className="flex justify-between gap-4">
          <dt className="min-w-0 break-words text-muted">{l.name}</dt>
          <dd className="whitespace-nowrap">{formatMoney(l.amount, currency)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-line pt-1.5 font-semibold">
        <dt>Total</dt>
        <dd className="whitespace-nowrap">{formatMoney(total, currency)}</dd>
      </div>
    </dl>
  </div>
);

/** Everything on one salary slip. */
export function SlipBreakdown({ slip }) {
  const extra = (kind) => slip.adjustments.filter((a) => a.kind === kind);
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        Paid for {slip.paidDays} of {slip.workingDays} working days{slip.unpaidDays > 0 && `, with ${slip.unpaidDays} on unpaid leave`}.
      </p>
      <div className="grid gap-6 sm:grid-cols-2">
        <Lines title="Earnings" lines={[...slip.earnings, ...extra('earning')]} total={slip.gross} currency={slip.currency} />
        <Lines title="Deductions" lines={[...slip.deductions, ...extra('deduction')]} total={slip.totalDeductions} currency={slip.currency} />
      </div>
      <p className="flex justify-between gap-4 border-t border-line pt-3 font-semibold tabular-nums">
        <span>Net pay</span>
        <span>{formatMoney(slip.net, slip.currency)}</span>
      </p>
    </div>
  );
}
