import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { lock, membersWith } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Employee, Leave, LeaveAdjustment, LeavePolicy } from '../../models/index.js';
import { LEAVE_TYPES, LIMITED_LEAVE } from '../../models/hr.js';
import { managesHr, myEmployee, today } from './access.js';
import { workCalendar } from './calendar.js';
import { countWorkingDays, overlapping } from './days.js';

const yearOf = (date) => Number(date.slice(0, 4));
const inDays = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** How many of a leave's days fall in each year. Leave covers at most two. */
async function daysPerYear(settings, { from, to, days }) {
  if (yearOf(from) === yearOf(to)) return new Map([[yearOf(from), days]]);
  const end = `${yearOf(from)}-12-31`;
  const first = Math.min(days, countWorkingDays(from, end, await workCalendar(settings, from, end)));
  return new Map([[yearOf(from), first], [yearOf(to), days - first]]);
}

/** The yearly allowance, reduced in the year someone joins to the months they are there, in half days. */
function entitlement(allowance, joinedOn, year) {
  if (allowance === null || yearOf(joinedOn) < year) return allowance;
  if (yearOf(joinedOn) > year) return 0;
  const months = 13 - Number(joinedOn.slice(5, 7));
  return Math.round((allowance * months * 2) / 12) / 2;
}

/** Allowance, use and what is left of each type of leave in a year. `null` means there is no limit. */
export async function leaveBalance(settings, employee, year) {
  const policy = await LeavePolicy.findOne();
  const adjustments = await LeaveAdjustment.find({ employeeId: employee._id, year });
  const leaves = await Leave.find({ employeeId: employee._id, status: { $in: ['pending', 'approved'] }, ...overlapping(`${year}-01-01`, `${year}-12-31`) });
  const sums = { approved: {}, pending: {} };
  for (const leave of leaves) {
    const days = (await daysPerYear(settings, leave)).get(year) ?? 0;
    sums[leave.status][leave.type] = (sums[leave.status][leave.type] ?? 0) + days;
  }
  return LEAVE_TYPES.map((type) => {
    const allowance = entitlement(policy?.[type] ?? null, employee.joinedOn, year);
    const adjustment = adjustments.find((a) => a.type === type);
    const taken = sums.approved[type] ?? 0;
    const pending = sums.pending[type] ?? 0;
    const extra = adjustment?.days ?? 0;
    return {
      type, allowance, adjustment: extra, adjustmentReason: adjustment?.reason ?? '', taken, pending,
      left: allowance === null ? null : allowance + extra - taken - pending,
    };
  });
}

/**
 * Refuses leave that goes over the allowance of any year it touches. A new request counts
 * against everything asked for so far; an approval only against what is already approved.
 */
export async function assertWithinAllowance(settings, employee, leave, { approving = false } = {}) {
  for (const [year, days] of await daysPerYear(settings, leave)) {
    const balance = (await leaveBalance(settings, employee, year)).find((b) => b.type === leave.type);
    if (balance.left === null || days === 0) continue;
    const left = Math.max(0, approving ? balance.left + balance.pending : balance.left);
    if (days <= left) continue;
    throw conflict(
      'LEAVE_LIMIT',
      approving
        ? `${employee.name} has ${inDays(left)} of ${leave.type} leave left for ${year}, and this takes ${days}. HR can adjust the balance.`
        : `You have ${inDays(left)} of ${leave.type} leave left for ${year}, and this takes ${days}. Choose fewer days or unpaid leave, or ask HR.`,
    );
  }
}

const year = z.coerce.number().int().min(2000).max(2100);
const present = async (req, employee, y) => ({ year: y, items: await leaveBalance(req.auth.organization.settings, employee, y) });

const onlyHr = async (req) => (await membersWith('hr.manage')).every((m) => m.userId._id.equals(req.auth.user._id));

const router = Router();

/** The caller's own balance, or anybody's for HR. */
router.get('/', can('hr.self', 'hr.manage'), validate({ query: z.object({ year: year.optional(), employeeId: s.objectId.optional() }) }), async (req, res) => {
  const { employeeId, year: y = yearOf(today(req)) } = req.valid.query;
  const mine = await myEmployee(req);
  let employee = mine;
  if (employeeId && !mine?._id.equals(employeeId)) employee = managesHr(req) ? await Employee.findById(employeeId) : null;
  if (!employee) throw notFound('Employee');
  res.json(await present(req, employee, y));
});

/** Adds or removes days for one person and year, for example leave carried over. Zero clears it. */
router.put(
  '/:id',
  can('hr.manage'),
  validate({
    params: s.idParams,
    body: z.object({ year, type: z.enum(LIMITED_LEAVE), days: z.number('Enter a number of days').min(-366).max(366).multipleOf(0.5, 'Use whole or half days'), reason: s.text(200).min(1, 'Give a reason') }),
  }),
  async (req, res) => {
    const { year: y, type, days, reason } = req.valid.body;
    const employee = await inTransaction(async () => {
      await lock(Employee, req.valid.params.id, 'Employee');
      const found = await Employee.findById(req.valid.params.id);
      if (found.userId && req.auth.user._id.equals(found.userId) && !(await onlyHr(req))) {
        throw conflict('OWN_BALANCE', 'Someone else has to adjust your own balance.');
      }
      const key = { employeeId: found._id, year: y, type };
      if (days === 0) await LeaveAdjustment.deleteOne(key);
      else await LeaveAdjustment.findOneAndUpdate(key, { days, reason }, { upsert: true });
      await recordAudit('leave_balance.adjusted', { targetType: 'Employee', targetId: found._id, metadata: { name: `${found.name}, ${y}` } });
      return found;
    });
    res.json(await present(req, employee, y));
  },
);

export default router;
