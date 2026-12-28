import { z } from 'zod';
import { addDays } from './money.js';
import { calendarDate } from './schemas.js';

const MAX_DAYS = 366 * 3;

/** Query validation for a report over calendar dates, both included. */
export const periodQuery = (extra = {}) =>
  z
    .object({ from: calendarDate, to: calendarDate, ...extra })
    .refine((v) => v.from <= v.to, { path: ['to'], message: 'Choose an end date after the start date' })
    .refine((v) => addDays(v.from, MAX_DAYS) >= v.to, { path: ['from'], message: 'Choose a period of up to 3 years' });

/** Adds up { currency, amount } rows. Different currencies are never combined. */
export function byCurrency(rows, key = 'amount') {
  const totals = new Map();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row[key]);
  return [...totals].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => a.currency.localeCompare(b.currency));
}

/** Every month a period touches, as YYYY-MM. */
export const monthsBetween = (from, to) => {
  const months = [];
  for (let [year, month] = from.split('-').map(Number); ; month += 1) {
    if (month > 12) [year, month] = [year + 1, 1];
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (key > to.slice(0, 7)) return months;
    months.push(key);
  }
};

/** Subtracts per currency. Results can be negative. */
export const difference = (plus, minus) => byCurrency([...plus, ...minus.map((m) => ({ ...m, amount: -m.amount }))]);
