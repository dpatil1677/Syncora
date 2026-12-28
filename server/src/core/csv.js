import { z } from 'zod';
import { inTransaction } from './db.js';
import { recordAudit } from './audit.js';
import { badRequest, forbidden } from './errors.js';

const MAX_ROWS = 50_000;
const BATCH = 500;

/** Adds `format=csv` to a list's query, which answers with every match instead of one page. */
export const exportable = { format: z.enum(['json', 'csv']).default('json') };

/** Amounts leave as plain decimals with the currency in its own column, so spreadsheets can add them up. */
export function decimal(minor, currency) {
  if (minor === null || minor === undefined) return '';
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  if (digits === 0) return String(minor);
  const text = String(Math.abs(minor)).padStart(digits + 1, '0');
  return `${minor < 0 ? '-' : ''}${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

/** Quotes a value. Text a spreadsheet would run as a formula gets a leading apostrophe. */
export function cell(value) {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  const isNumber = /^-?\d+(\.\d+)?$/.test(text);
  if (/^[=+\-@\t\r]/.test(text) && !isNumber) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Streams a query as a CSV file, a batch at a time. `columns` maps headings to functions of a
 * record. The query must already hold the caller's own filter. Every export is audited.
 */
export async function sendCsv(req, res, name, query, columns) {
  if (!req.auth.permissions.includes('data.export')) throw forbidden('CANNOT_EXPORT', 'Ask an administrator for permission to export data.');
  const rows = await query.model.countDocuments(query.getFilter());
  if (rows > MAX_ROWS) throw badRequest('EXPORT_TOO_LARGE', `This would export ${rows.toLocaleString('en')} rows. Filter the list to at most ${MAX_ROWS.toLocaleString('en')}.`);
  await inTransaction(() => recordAudit('data.exported', { metadata: { name: `${name}, ${rows} ${rows === 1 ? 'row' : 'rows'}` } }));

  const day = new Date().toISOString().slice(0, 10);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${day}.csv"`, 'Cache-Control': 'no-store' });
  // The byte order mark makes Excel read accents and Indian scripts correctly.
  res.write(`\uFEFF${Object.keys(columns).map(cell).join(',')}\r\n`);
  const getters = Object.values(columns);
  for await (const record of query.cursor({ batchSize: BATCH })) {
    if (res.destroyed) return; // the browser went away
    const ok = res.write(`${getters.map((get) => cell(get(record))).join(',')}\r\n`);
    if (!ok) await new Promise((resolve) => { res.once('drain', resolve); res.once('close', resolve); });
  }
  res.end();
}
