/** Formats minor units with the currency code, for example "INR 50,000.00". */
export function formatMoney(minor, currency) {
  const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency, currencyDisplay: 'code' });
  const digits = format.resolvedOptions().maximumFractionDigits;
  return format.format(minor / 10 ** digits).replace(/\u00a0/g, ' ');
}

/** Today's calendar date in a time zone, as YYYY-MM-DD. */
export const todayIn = (timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

export const formatCalendarDate = (date) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** For example "December 2026", from YYYY-MM. */
export const formatMonth = (month) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

/** The instant of a calendar date and a clock time (HH:MM) in a time zone. */
export function instantAt(date, time, timeZone) {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  const offsetAt = (instant) => {
    const p = Object.fromEntries(format.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant;
  };
  // The second pass corrects times that are on the other side of a clock change.
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess));
}

/** The instant a calendar date begins in a time zone. */
export const startOfDay = (date, timeZone) => instantAt(date, '00:00', timeZone);

export const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
