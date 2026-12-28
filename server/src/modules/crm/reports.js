import { Router } from 'express';
import mongoose from 'mongoose';
import { addDays, startOfDay } from '../../core/money.js';
import { byCurrency, monthsBetween, periodQuery } from '../../core/reporting.js';
import * as s from '../../core/schemas.js';
import { validate } from '../../middleware/index.js';
import { Deal, Lead, User } from '../../models/index.js';
import { OPEN_STAGES } from '../../models/crm.js';
import { ownFilter } from './access.js';

const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const countIf = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });

const router = Router();

/**
 * Sales performance over calendar dates in the organization's time zone.
 * Leads count by the day they were added, and outcomes by the day the deal closed.
 * Covers the caller's own records, or everyone's with crm.all.
 */
router.get('/sales', validate({ query: periodQuery({ ownerId: s.objectId.optional() }) }), async (req, res) => {
  const { from, to, ownerId } = req.valid.query;
  const { timezone } = req.auth.organization.settings;
  const within = { $gte: startOfDay(from, timezone), $lt: startOfDay(addDays(to, 1), timezone) };
  const scope = { $and: [ownFilter(req), ownerId ? { ownerId: new mongoose.Types.ObjectId(ownerId) } : {}] };

  const [leads, outcomes, open] = await Promise.all([
    Lead.aggregate([
      { $match: { ...scope, createdAt: within } },
      {
        $group: {
          _id: { ownerId: '$ownerId', source: { $toLower: '$source' } },
          source: { $first: '$source' },
          count: { $sum: 1 },
          converted: countIf({ $eq: ['$status', 'converted'] }),
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Deal.aggregate([
      { $match: { ...scope, stage: { $in: ['won', 'lost'] }, closedAt: within } },
      {
        $group: {
          _id: {
            ownerId: '$ownerId',
            stage: '$stage',
            currency: '$currency',
            month: { $dateToString: { date: '$closedAt', format: '%Y-%m', timezone } },
          },
          count: { $sum: 1 },
          amount: { $sum: '$amount' },
        },
      },
    ]),
    Deal.aggregate([
      { $match: { ...scope, stage: { $in: OPEN_STAGES } } },
      {
        $group: {
          _id: '$currency',
          count: { $sum: 1 },
          amount: { $sum: '$amount' },
          expected: { $sum: { $divide: [{ $multiply: ['$amount', '$probability'] }, 100] } },
        },
      },
    ]),
  ]);

  const closed = outcomes.map(({ _id, count, amount }) => ({ ..._id, count, amount }));
  const won = closed.filter((d) => d.stage === 'won');
  const lost = closed.filter((d) => d.stage === 'lost');
  const pipeline = open.map(({ _id, ...rest }) => ({ currency: _id, ...rest, expected: Math.round(rest.expected) }));

  const sources = new Map();
  for (const { _id, source, count, converted } of leads) {
    const entry = sources.get(_id.source) ?? { source, leads: 0, converted: 0 };
    entry.leads += count;
    entry.converted += converted;
    sources.set(_id.source, entry);
  }

  const ownerIds = [...new Set([...leads.map((l) => String(l._id.ownerId)), ...closed.map((d) => String(d.ownerId))])];
  const names = new Map((await User.find({ _id: { $in: ownerIds } }).select('name')).map((u) => [u.id, u.name]));
  const of = (id) => (row) => String(row.ownerId ?? row._id.ownerId) === id;

  const leadCount = sum(leads, 'count');
  const converted = sum(leads, 'converted');
  const wonCount = sum(won, 'count');
  const lostCount = sum(lost, 'count');
  res.json({
    from,
    to,
    leads: { added: leadCount, converted, conversionRate: percent(converted, leadCount) },
    deals: {
      won: wonCount,
      lost: lostCount,
      winRate: percent(wonCount, wonCount + lostCount),
      wonValue: byCurrency(won),
      averageWon: byCurrency(won).map(({ currency, amount }) => ({
        currency,
        amount: Math.round(amount / sum(won.filter((d) => d.currency === currency), 'count')),
      })),
    },
    // The pipeline is as of now, whatever the period.
    pipeline: { open: sum(pipeline, 'count'), value: byCurrency(pipeline), expected: byCurrency(pipeline, 'expected') },
    months: monthsBetween(from, to).map((month) => {
      const rows = won.filter((d) => d.month === month);
      const counts = new Map(byCurrency(rows, 'count').map((c) => [c.currency, c.amount]));
      return { month, wonValue: byCurrency(rows).map((v) => ({ ...v, count: counts.get(v.currency) })) };
    }),
    sources: [...sources.values()]
      .map((x) => ({ ...x, conversionRate: percent(x.converted, x.leads) }))
      .sort((a, b) => b.leads - a.leads),
    team: ownerIds
      .map((id) => {
        const wins = won.filter(of(id));
        const losses = sum(lost.filter(of(id)), 'count');
        const winCount = sum(wins, 'count');
        return {
          id,
          name: names.get(id) ?? 'Former member',
          leads: sum(leads.filter(of(id)), 'count'),
          won: winCount,
          lost: losses,
          winRate: percent(winCount, winCount + losses),
          wonValue: byCurrency(wins),
        };
      })
      .sort((a, b) => b.won - a.won || a.name.localeCompare(b.name)),
  });
});

export default router;
