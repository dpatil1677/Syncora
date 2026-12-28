import { Router } from 'express';
import { byCurrency, difference, monthsBetween, periodQuery } from '../../core/reporting.js';
import { can, validate } from '../../middleware/index.js';
import { Expense, Invoice, Payment, Project } from '../../models/index.js';

const count = (rows) => rows.reduce((total, row) => total + row.count, 0);
const monthOf = (field) => ({ $substrCP: [field, 0, 7] });

/** Groups matching records and returns flat rows of the keys, a count and the sums. */
async function totals(Model, match, keys, sums) {
  const rows = await Model.aggregate([
    { $match: match },
    {
      $group: {
        _id: { currency: '$currency', ...keys },
        count: { $sum: 1 },
        ...Object.fromEntries(Object.entries(sums).map(([name, field]) => [name, { $sum: field }])),
      },
    },
  ]);
  return rows.map(({ _id, ...rest }) => ({ ..._id, ...rest }));
}

const router = Router();

/**
 * Operational figures over calendar dates, not accounting statements. Invoices count by
 * issue date, receipts by the day received and approved expenses by the day spent. Void
 * invoices and reversed payments are left out. Margins use invoiced amounts before tax.
 */
router.get('/financial', can('erp.reports'), validate({ query: periodQuery() }), async (req, res) => {
  const { from, to } = req.valid.query;
  const within = { $gte: from, $lte: to };
  const [invoices, payments, expenses, owed] = await Promise.all([
    totals(Invoice, { status: 'issued', issuedOn: within }, { projectId: '$projectId', month: monthOf('$issuedOn') }, { amount: '$total', beforeTax: '$subtotal' }),
    totals(Payment, { reversedAt: null, receivedOn: within }, { month: monthOf('$receivedOn') }, { amount: '$amount' }),
    totals(Expense, { status: 'approved', spentOn: within }, { projectId: '$projectId', category: '$category', month: monthOf('$spentOn') }, { amount: '$amount' }),
    totals(Invoice, { status: 'issued', balance: { $gt: 0 } }, {}, { amount: '$balance' }),
  ]);
  const beforeTax = (rows) => byCurrency(rows, 'beforeTax');

  const projectIds = [...new Set([...invoices, ...expenses].map((r) => r.projectId && String(r.projectId)).filter(Boolean))];
  const projects = await Project.find({ _id: { $in: projectIds } }).select('name number').sort('-createdAt');
  const ofProject = (id) => (row) => String(row.projectId) === id;
  const general = expenses.filter((e) => !e.projectId);

  res.json({
    from,
    to,
    invoiced: { count: count(invoices), total: byCurrency(invoices), beforeTax: beforeTax(invoices) },
    collected: { count: count(payments), total: byCurrency(payments) },
    expenses: { count: count(expenses), total: byCurrency(expenses) },
    margin: difference(beforeTax(invoices), byCurrency(expenses)),
    // As of now, whatever the period.
    outstanding: { count: count(owed), total: byCurrency(owed) },
    months: monthsBetween(from, to).map((month) => {
      const during = (rows) => byCurrency(rows.filter((r) => r.month === month));
      return { month, invoiced: during(invoices), collected: during(payments), expenses: during(expenses) };
    }),
    categories: [...new Set(expenses.map((e) => e.category))]
      .map((category) => {
        const rows = expenses.filter((e) => e.category === category);
        return { category, count: count(rows), total: byCurrency(rows) };
      })
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
    projects: projects.map((p) => {
      const invoiced = beforeTax(invoices.filter(ofProject(p.id)));
      const costs = byCurrency(expenses.filter(ofProject(p.id)));
      return { id: p.id, number: p.number, name: p.name, invoiced, costs, contribution: difference(invoiced, costs) };
    }),
    generalCosts: byCurrency(general),
  });
});

export default router;
