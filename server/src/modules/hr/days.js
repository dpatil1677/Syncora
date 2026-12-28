import { addDays } from '../../core/money.js';

export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Every calendar date from `from` to `to`, both included. */
export function datesBetween(from, to) {
  const dates = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}
/** First and last date of a month given as YYYY-MM. */
export function monthBounds(month) {
  const first = `${month}-01`;
  return [first, addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1)];
}
/** `calendar` comes from workCalendar() and has to cover the period. */
export const countWorkingDays = (from, to, calendar) => datesBetween(from, to).filter(calendar.isWorking).length;

/** Mongo filter for leave that covers any day of a period. */
export const overlapping = (from, to) => ({ from: { $lte: to }, to: { $gte: from } });

/** What one employee did on one day. `leave` is their approved leave for it, if any. */
export function describeDay({ date, record, leave, calendar }) {
  const state = () => {
    if (record) return 'present';
    if (calendar.holidays.has(date)) return 'holiday';
    if (!calendar.isWorking(date)) return 'day_off';
    if (leave) return leave.halfDay ? 'half_leave' : 'leave';
    return 'missing';
  };
  return {
    date,
    state: state(),
    holiday: calendar.holidays.get(date) ?? null,
    halfDay: Boolean(leave?.halfDay),
    checkIn: record?.checkIn ?? null,
    checkOut: record?.checkOut ?? null,
    minutes: record?.checkOut ? Math.round((record.checkOut - record.checkIn) / 60_000) : null,
    corrected: record?.corrected ?? false,
  };
}
