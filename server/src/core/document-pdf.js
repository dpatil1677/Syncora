import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { formatCalendarDate, formatMoney } from './money.js';

// Embedded because the built-in PDF fonts lack Devanagari and most accented letters.
const font = (path) => fileURLToPath(import.meta.resolve(`@expo-google-fonts/noto-sans-devanagari/${path}`));
const REGULAR = font('400Regular/NotoSansDevanagari_400Regular.ttf');
const BOLD = font('700Bold/NotoSansDevanagari_700Bold.ttf');

export const INK = '#16211d';
export const MUTED = '#59665f';
const LINE = '#dfe3dc';
export const MARGIN = 48;

const COLUMNS = [
  { key: 'description', label: 'Description', width: 219 },
  { key: 'quantity', label: 'Qty', width: 50, align: 'right' },
  { key: 'unitPrice', label: 'Unit price', width: 90, align: 'right' },
  { key: 'taxRate', label: 'Tax', width: 45, align: 'right' },
  { key: 'amount', label: 'Amount', width: 95, align: 'right' },
];

/**
 * Starts a PDF with the organization on the left and the document's title and details on the right.
 * Returns drawing tools, the position below the header, and finish(), which resolves to a buffer.
 */
export function startPdf({ title, number, issuer, warning, details }) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    bufferPages: true,
    info: { Title: `${title} ${number}`, Author: issuer.name },
  });
  const done = new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('regular', REGULAR).registerFont('bold', BOLD);

  const width = doc.page.width - MARGIN * 2;
  const write = (value, x, y, { face = 'regular', size = 9.5, color = INK, ...options } = {}) => {
    doc.font(face).fontSize(size).fillColor(color).text(value, x, y, options);
    return doc.y;
  };
  const heightOf = (value, options, face = 'regular', size = 9.5) => doc.font(face).fontSize(size).heightOfString(value, options);
  const rule = (y) => doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).lineWidth(0.7).strokeColor(LINE).stroke();

  const half = width / 2 - 12;
  const right = MARGIN + half + 24;
  let left = write(issuer.name, MARGIN, MARGIN, { face: 'bold', size: 15, width: half });
  for (const value of [issuer.address, issuer.email, issuer.phone, issuer.website]) {
    if (value) left = write(value, MARGIN, left, { color: MUTED, width: half });
  }
  let side = write(title, right, MARGIN, { face: 'bold', size: 15, width: half, align: 'right' });
  side = write(number, right, side, { width: half, align: 'right' });
  if (warning) side = write(warning, right, side, { color: '#b3261e', width: half, align: 'right' });
  for (const [label, value] of details) {
    side = write(`${label}: ${value}`, right, side, { color: MUTED, width: half, align: 'right' });
  }

  const finish = () => {
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i += 1) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // writing inside the margin would otherwise add a page
      write(`${number}, page ${i + 1} of ${count}`, MARGIN, doc.page.height - MARGIN + 4, {
        size: 8,
        color: MUTED,
        width,
        align: 'center',
        lineBreak: false,
      });
    }
    doc.end();
    return done;
  };
  return { doc, write, heightOf, rule, finish, width, bottom: doc.page.height - MARGIN - 24, top: Math.max(left, side) + 22 };
}

/**
 * Renders a quotation or invoice to a PDF buffer. `dates` maps labels to calendar dates,
 * `warning` marks a document that is not in force, and `settlement` lists lines under the total.
 */
export function renderDocument({ title, document, issuer, recipient, recipientLabel, dates, warning, settlement = [] }) {
  const details = Object.entries(dates).map(([label, date]) => [label, formatCalendarDate(date)]);
  const pdf = startPdf({ title, number: document.number ?? 'Not numbered yet', issuer, warning, details });
  const { doc, write, heightOf, rule, width, bottom } = pdf;
  const plain = (minor) => formatMoney(minor, document.currency).replace(/^\S+\s/, '');

  let y = pdf.top;
  y = write(recipientLabel, MARGIN, y, { color: MUTED });
  y = write(recipient.name, MARGIN, y, { face: 'bold', size: 11, width });
  for (const value of [recipient.address, recipient.email, recipient.phone]) {
    if (value) y = write(value, MARGIN, y, { color: MUTED, width });
  }
  y += 20;

  /* Items */
  const drawRow = (values, options) => {
    let x = MARGIN;
    for (const column of COLUMNS) {
      write(values[column.key], x, y, { ...options, width: column.width - 8, align: column.align });
      x += column.width;
    }
  };
  const tableHead = () => {
    drawRow(Object.fromEntries(COLUMNS.map((c) => [c.key, c.label])), { color: MUTED });
    y += 18;
    rule(y);
    y += 8;
  };
  const ensure = (height, onNewPage) => {
    if (y + height <= bottom) return;
    doc.addPage();
    y = MARGIN;
    onNewPage?.();
  };
  tableHead();
  for (const item of document.items) {
    const row = {
      description: item.description,
      quantity: String(item.quantity),
      unitPrice: plain(item.unitPrice),
      taxRate: `${item.taxRate}%`,
      amount: plain(item.amount),
    };
    const height = Math.max(...COLUMNS.map((c) => heightOf(row[c.key], { width: c.width - 8 })));
    ensure(height + 14, tableHead);
    drawRow(row);
    y += height + 7;
    rule(y);
    y += 7;
  }

  /* Totals */
  ensure(80 + settlement.length * 20);
  y += 6;
  const totalLine = (label, minor, options = {}) => {
    write(label, MARGIN + width - 290, y, { width: 110, color: MUTED, ...options });
    y = write(formatMoney(minor, document.currency), MARGIN + width - 180, y, { width: 172, align: 'right', ...options }) + 5;
  };
  totalLine('Subtotal', document.subtotal);
  totalLine('Tax', document.tax);
  totalLine('Total', document.total, { face: 'bold', size: 12, color: INK });
  for (const [label, minor] of settlement) totalLine(label, minor);

  if (document.notes) {
    y += 16;
    ensure(50);
    y = write('Notes', MARGIN, y, { face: 'bold' });
    // Long notes flow onto further pages by themselves.
    write(document.notes, MARGIN, y + 2, { width, color: MUTED });
  }
  return pdf.finish();
}

export const sendPdf = (res, name, pdf) =>
  res
    .set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${name}.pdf"`,
      'Cache-Control': 'private, no-store',
    })
    .send(pdf);
