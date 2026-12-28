import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formatMoney, previewTotals, toInput, toMinor } from '../lib/money.js';
import { Alert, Button, Cell, Field, Panel, Table } from './ui.jsx';

let nextKey = 0;
const blankItem = () => ({ key: (nextKey += 1), description: '', quantity: '1', unitPrice: '', taxRate: '18' });
const toNumber = (text) => (text.trim() === '' ? null : Number(text));

const toRows = (items, currency) =>
  items?.length
    ? items.map((i) => ({
        ...blankItem(),
        description: i.description,
        quantity: String(i.quantity),
        unitPrice: toInput(i.unitPrice, currency),
        taxRate: String(i.taxRate ?? 18),
      }))
    : [blankItem()];

/** Editable lines for a quotation or invoice. `items` is what the API expects. */
export function useLineItems(initial, currency) {
  const [rows, setRows] = useState(() => toRows(initial, currency));
  const items = rows.map((i) => ({
    description: i.description,
    quantity: toNumber(i.quantity),
    unitPrice: toMinor(i.unitPrice, currency),
    taxRate: toNumber(i.taxRate),
  }));
  return { rows, setRows, items, currency, fill: (next) => setRows(toRows(next, currency)) };
}

export function Totals({ subtotal, tax, total, currency, children }) {
  return (
    <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1.5 text-sm tabular-nums">
      <dt className="text-muted">Subtotal</dt>
      <dd className="text-right">{formatMoney(subtotal, currency)}</dd>
      <dt className="text-muted">Tax</dt>
      <dd className="text-right">{formatMoney(tax, currency)}</dd>
      <dt className="text-base font-semibold">Total</dt>
      <dd className="text-right text-base font-semibold">{formatMoney(total, currency)}</dd>
      {children}
    </dl>
  );
}

export function LineItemEditor({ lines: { rows, setRows, items, currency }, errors }) {
  const change = (key, name) => (e) => {
    const { value } = e.target;
    setRows((list) => list.map((i) => (i.key === key ? { ...i, [name]: value } : i)));
  };
  return (
    <>
      <div className="mb-4 empty:hidden">
        <Alert>{errors.items}</Alert>
      </div>
      <Panel className="divide-y divide-line">
        {rows.map((item, index) => {
          const input = (name, label, props) => (
            <Field label={label} value={item[name]} onChange={change(item.key, name)} error={errors[`items.${index}.${name}`]} {...props} />
          );
          return (
            <fieldset key={item.key} className="grid grid-cols-[4.75rem_minmax(0,1fr)_4.75rem] items-start gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_5.5rem_9rem_5.5rem_auto]">
              <legend className="sr-only">Item {index + 1}</legend>
              <div className="col-span-3 sm:col-span-1">{input('description', 'Description')}</div>
              {input('quantity', 'Quantity', { inputMode: 'decimal' })}
              {input('unitPrice', `Price (${currency})`, { inputMode: 'decimal' })}
              {input('taxRate', 'Tax %', { inputMode: 'decimal' })}
              <Button variant="ghost" aria-label={`Remove item ${index + 1}`} disabled={rows.length === 1} className="col-span-3 justify-self-end px-3 sm:col-span-1 sm:mt-6.5" onClick={() => setRows((list) => list.filter((i) => i.key !== item.key))}>
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </fieldset>
          );
        })}
        <div className="flex flex-wrap items-start justify-between gap-4 p-4">
          <Button variant="secondary" disabled={rows.length >= 50} onClick={() => setRows((list) => [...list, blankItem()])}>
            <Plus aria-hidden className="size-4" />
            Add item
          </Button>
          <Totals {...previewTotals(items.filter((i) => Number.isInteger(i.unitPrice)))} currency={currency} />
        </div>
      </Panel>
    </>
  );
}

export const LineItemTable = ({ items, currency }) => (
  <Table columns={['Description', 'Quantity', 'Unit price', 'Tax', 'Amount']}>
    {items.map((item, i) => (
      <tr key={i} className="tabular-nums">
        <Cell className="min-w-48 whitespace-pre-line">{item.description}</Cell>
        <Cell>{item.quantity}</Cell>
        <Cell>{formatMoney(item.unitPrice, currency)}</Cell>
        <Cell>{item.taxRate}%</Cell>
        <Cell>{formatMoney(item.amount, currency)}</Cell>
      </tr>
    ))}
  </Table>
);

export const daysFromNow = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export async function downloadPdf(path, name) {
  const { data } = await api.get(path, { responseType: 'blob' });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
