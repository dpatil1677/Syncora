import { z } from 'zod';
import { badRequest } from './errors.js';
import { MAX_MONEY, money } from './schemas.js';

const twoDecimals = (n) => Number.isInteger(Math.round(n * 1e6) / 1e4);
const item = z.object({
  description: z.string().trim().min(1, 'Describe this item').max(500),
  quantity: z
    .number('Enter a quantity')
    .positive('Enter a quantity above 0')
    .max(100_000, 'This quantity is too large')
    .refine(twoDecimals, 'Use at most 2 decimals'),
  unitPrice: money.max(1e10, 'This price is too large'),
  taxRate: z.number('Enter a tax rate').min(0, 'Enter 0 to 100').max(100, 'Enter 0 to 100').refine(twoDecimals, 'Use at most 2 decimals'),
});
/** Request validation for the lines of a quotation or invoice. */
export const lineItems = z.array(item).min(1, 'Add at least one item').max(50, 'Use at most 50 items');

const divideRounded = (value, divisor) => (value + divisor / 2n) / divisor;

/**
 * Line amounts and totals in exact integer arithmetic. Quantity has at most 2 decimals and
 * the tax rate at most 2, so both become whole numbers. Tax is rounded per line, half up.
 */
export function calculateTotals(items) {
  let subtotal = 0n;
  let tax = 0n;
  const lines = items.map((item) => {
    const amount = divideRounded(BigInt(item.unitPrice) * BigInt(Math.round(item.quantity * 100)), 100n);
    subtotal += amount;
    tax += divideRounded(amount * BigInt(Math.round(item.taxRate * 100)), 10_000n);
    return { ...item, amount: Number(amount) };
  });
  return { items: lines, subtotal: Number(subtotal), tax: Number(tax), total: Number(subtotal + tax) };
}

export const fieldProblem = (field, message) =>
  badRequest('VALIDATION_FAILED', 'Check the highlighted fields.', [{ field, message }]);

/** calculateTotals() for client input: also rejects totals outside exact integer range. */
export function checkedTotals(items) {
  const totals = calculateTotals(items);
  if (totals.total > MAX_MONEY) throw fieldProblem('items', 'The total is too large');
  return totals;
}

export const presentItems = (items) =>
  items.map(({ description, quantity, unitPrice, taxRate, amount }) => ({ description, quantity, unitPrice, taxRate, amount }));

/** The organization's details as they are printed on a document. */
export function issuerOf(organization) {
  const { email, phone, address, website } = organization.contact ?? {};
  return { name: organization.name, email, phone, address, website };
}
