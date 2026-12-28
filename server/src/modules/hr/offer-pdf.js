import { MARGIN, MUTED, startPdf } from '../../core/document-pdf.js';
import { formatCalendarDate, formatMoney } from '../../core/money.js';

const KINDS = { full_time: 'full-time position', part_time: 'part-time position', contract: 'contract position', intern: 'internship' };

/** Renders an offer letter to a PDF buffer. `parties` are frozen in a sent offer and current in a draft. */
export function renderOffer(offer, { issuer, recipient, department, issuedOn }) {
  const pdf = startPdf({
    title: 'Offer letter',
    number: offer.number,
    issuer,
    warning: { draft: 'Draft, not yet issued', withdrawn: 'Withdrawn' }[offer.status],
    details: [['Date', formatCalendarDate(issuedOn)], ['Reply by', formatCalendarDate(offer.replyBy)]],
  });
  const { doc, write, heightOf, rule, width, bottom } = pdf;
  const text = { width, size: 10.5, lineGap: 3 };
  let y = pdf.top;
  const room = (height) => {
    if (y + height <= bottom) return;
    doc.addPage();
    y = MARGIN;
  };

  y = write(recipient.name, MARGIN, y, { face: 'bold', size: 11, width });
  for (const value of [recipient.email, recipient.phone]) if (value) y = write(value, MARGIN, y, { color: MUTED, width });
  y = write(`Dear ${recipient.name},`, MARGIN, y + 20, text);
  y = write(
    `We are pleased to offer you the position of ${offer.designation}${department ? ` in the ${department} department` : ''} at ${issuer.name}. This is ${offer.employmentType === 'intern' ? 'an' : 'a'} ${KINDS[offer.employmentType]}, and your first day would be ${formatCalendarDate(offer.joinsOn)}.`,
    MARGIN, y + 8, text,
  );
  y = write('Your monthly pay, before deductions, would be:', MARGIN, y + 8, text) + 10;

  const pair = (name, value, face) => {
    const height = heightOf(name, { width: width - 140 }, face, 10.5);
    room(height + 8);
    write(name, MARGIN, y, { face, size: 10.5, width: width - 140 });
    write(value, MARGIN + width - 130, y, { face, size: 10.5, width: 130, align: 'right' });
    y += height + 6;
  };
  rule(y);
  y += 8;
  for (const line of offer.earnings) pair(line.name, formatMoney(line.amount, offer.currency));
  rule(y);
  y += 8;
  pair('Total each month', formatMoney(offer.earnings.reduce((sum, l) => sum + l.amount, 0), offer.currency), 'bold');

  if (offer.terms) {
    room(60);
    y = write('Terms', MARGIN, y + 12, { ...text, face: 'bold' });
    y = write(offer.terms, MARGIN, y + 2, text);
  }
  room(150);
  y = write(`To accept, sign below and return this letter by ${formatCalendarDate(offer.replyBy)}. We look forward to working with you.`, MARGIN, y + 12, text);

  y += 56;
  const column = width / 2 - 24;
  [[MARGIN, `For ${issuer.name}`], [MARGIN + width / 2 + 24, `${recipient.name}, date`]].forEach(([x, label]) => {
    doc.moveTo(x, y).lineTo(x + column, y).lineWidth(0.7).strokeColor(MUTED).stroke();
    write(label, x, y + 6, { color: MUTED, width: column });
  });
  return pdf.finish();
}
