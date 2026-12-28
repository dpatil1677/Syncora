import { Router } from 'express';
import { z } from 'zod';
import { membersWith, person } from '../../core/records.js';
import { can, validate } from '../../middleware/index.js';
import { leaveByUser } from '../hr/availability.js';
import { runsAll } from './access.js';
import expenses from './expenses.js';
import invoiceRoutes from './invoices.js';
import payments from './payments.js';
import { milestones, projects } from './projects.js';
import reports from './reports.js';
import { tasks } from './tasks.js';

/** Every route checks its own permission, because each part of ERP has different users. */
export default function erpRoutes(limiters) {
  const router = Router();

  /** People who can be given tasks, or who can manage a project. */
  router.get('/people', can('erp.projects'), validate({ query: z.object({ role: z.enum(['assignee', 'manager']) }) }), async (req, res) => {
    const managers = req.valid.query.role === 'manager';
    const members = await membersWith(managers ? 'erp.projects' : 'erp.tasks', managers && !runsAll(req) ? { userId: req.auth.user._id } : {});
    // Approved leave in the next weeks, so work is not planned for someone who is away.
    const away = managers ? new Map() : await leaveByUser(req, members.map((m) => m.userId._id));
    const items = members.map((m) => ({ ...person(m.userId), away: away.get(m.userId.id) ?? [] }));
    res.json({ items: items.sort((a, b) => a.name.localeCompare(b.name)) });
  });

  router.use('/projects', projects);
  router.use('/milestones', milestones);
  router.use('/tasks', tasks);
  router.use('/invoices', invoiceRoutes(limiters));
  router.use('/payments', payments);
  router.use('/expenses', expenses);
  router.use('/reports', reports);
  return router;
}
