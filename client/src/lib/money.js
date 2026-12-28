// Amounts travel as whole minor units (paise, cents), the same as in the API.
const digitsOf = (currency) => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;

export const formatMoney = (minor, currency) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(minor / 10 ** digitsOf(currency));

/** Short form for chart axes, such as ₹2.5L. */
export const formatCompact = (minor, currency) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 2 }).format(minor / 10 ** digitsOf(currency));

/** For filling an amount input. */
export const toInput = (minor, currency) =>
  minor === null || minor === undefined ? '' : (minor / 10 ** digitsOf(currency)).toFixed(digitsOf(currency));

/** Parses "50,000.50" without floating point. Empty gives null; anything invalid gives -1, which the API rejects. */
export function toMinor(input, currency) {
  const value = input.replace(/[,\s]/g, '');
  if (value === '') return null;
  const digits = digitsOf(currency);
  const match = /^(\d+)(?:\.(\d*))?$/.exec(value);
  if (!match || (match[2] ?? '').length > digits) return -1;
  return Number(match[1] + (match[2] ?? '').padEnd(digits, '0'));
}

const divideRounded = (value, divisor) => (value + divisor / 2n) / divisor;

/** Live preview of quotation and invoice totals. Mirrors server/src/core/line-items.js, which decides. */
export function previewTotals(items) {
  let subtotal = 0n;
  let tax = 0n;
  for (const { quantity, unitPrice, taxRate } of items) {
    if (!(quantity > 0) || !(unitPrice >= 0) || !(taxRate >= 0)) continue;
    const amount = divideRounded(BigInt(unitPrice) * BigInt(Math.round(quantity * 100)), 100n);
    subtotal += amount;
    tax += divideRounded(amount * BigInt(Math.round(taxRate * 100)), 10_000n);
  }
  return { subtotal: Number(subtotal), tax: Number(tax), total: Number(subtotal + tax) };
}
