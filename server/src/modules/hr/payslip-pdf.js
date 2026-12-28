import { INK, MARGIN, MUTED, startPdf } from '../../core/document-pdf.js';
import { formatCalendarDate, formatMoney, formatMonth } from '../../core/money.js';

/** Renders an approved salary slip to a PDF buffer. */
export function renderPayslip(slip, payroll) {
  const { employee, currency } = slip;
  const month = formatMonth(slip.period);
  const pdf = startPdf({
    title: 'Salary slip',
    number: `${month}, ${employee.code}`,
    issuer: payroll.issuer,
    details: [['Approved', formatCalendarDate(payroll.approvedOn)]],
  });
  const { doc, write, heightOf, rule, width, bottom } = pdf;
  const column = width / 2 - 12;
  const right = MARGIN + column + 24;

  let y = write('Paid to', MARGIN, pdf.top, { color: MUTED });
  y = write(employee.name, MARGIN, y, { face: 'bold', size: 11, width });
  y = write([employee.designation, employee.department].filter(Boolean).join(', '), MARGIN, y, { color: MUTED, width });
  y = write(`Paid for ${slip.paidDays} of ${slip.workingDays} working days${slip.unpaidDays ? `, ${slip.unpaidDays} on unpaid leave` : ''}`, MARGIN, y + 4, { width });
  y += 22;

  /* Earnings and deductions side by side. A long list continues on the next page. */
  const extra = (kind) => slip.adjustments.filter((a) => a.kind === kind);
  const earnings = [...slip.earnings, ...extra('earning')];
  const deductions = [...slip.deductions, ...extra('deduction')];
  const plain = (minor) => formatMoney(minor, currency).replace(/^\S+\s/, '');
  const pair = (x, name, value, options) => {
    write(name, x, y, { width: column - 100, ...options });
    write(value, x + column - 95, y, { width: 95, align: 'right', ...options });
  };
  const head = () => {
    pair(MARGIN, 'Earnings', `Amount (${currency})`, { color: MUTED });
    pair(right, 'Deductions', `Amount (${currency})`, { color: MUTED });
    y += 18;
    rule(y);
    y += 8;
  };
  head();
  for (let i = 0; i < Math.max(earnings.length, deductions.length); i += 1) {
    const row = [earnings[i], deductions[i]];
    const height = Math.max(...row.filter(Boolean).map((l) => heightOf(l.name, { width: column - 100 })));
    if (y + height + 110 > bottom) {
      doc.addPage();
      y = MARGIN;
      head();
    }
    if (row[0]) pair(MARGIN, row[0].name, plain(row[0].amount));
    if (row[1]) pair(right, row[1].name, plain(row[1].amount));
    y += height + 6;
  }
  y += 2;
  rule(y);
  y += 8;
  pair(MARGIN, 'Gross pay', plain(slip.gross), { face: 'bold' });
  pair(right, 'Total deductions', plain(slip.totalDeductions), { face: 'bold' });
  y += 38;
  write('Net pay', MARGIN, y, { face: 'bold', size: 12, color: INK });
  y = write(formatMoney(slip.net, currency), MARGIN + 100, y, { face: 'bold', size: 12, width: width - 100, align: 'right' });
  write('This slip was generated from approved payroll and needs no signature.', MARGIN, y + 24, { size: 8, color: MUTED, width });
  return pdf.finish();
}
