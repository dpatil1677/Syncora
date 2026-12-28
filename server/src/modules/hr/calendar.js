import { Holiday, Leave } from '../../models/index.js';
import { countWorkingDays, overlapping, weekday } from './days.js';

/** Which days people work between two dates: the organization's working days, without its holidays. */
export async function workCalendar({ workingDays }, from, to) {
  const rows = await Holiday.find({ date: { $gte: from, $lte: to } });
  const holidays = new Map(rows.map((h) => [h.date, h.name]));
  return { holidays, isWorking: (date) => workingDays.includes(weekday(date)) && !holidays.has(date) };
}

/** Counts open and approved leave around a date again, after a holiday there changed. Returns what changed. */
export async function recountLeave(settings, date) {
  const changed = [];
  for (const leave of await Leave.find({ status: { $in: ['pending', 'approved'] }, ...overlapping(date, date) })) {
    const days = countWorkingDays(leave.from, leave.to, await workCalendar(settings, leave.from, leave.to)) * (leave.halfDay ? 0.5 : 1);
    if (days === leave.days) continue;
    leave.days = days;
    await leave.save();
    changed.push(leave);
  }
  return changed;
}
