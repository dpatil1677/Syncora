import { Router } from 'express';
import { z } from 'zod';
import { searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { validate } from '../../middleware/index.js';
import { Candidate, Contact, Customer, Deal, Employee, Invoice, Lead, Project, Quotation, Task, Ticket } from '../../models/index.js';
import { customerFilter, ownFilter, seesAll } from '../crm/access.js';
import { ticketFilter } from '../crm/tickets.js';
import { projectFilter, viaProjects } from '../erp/access.js';
import { taskFilter } from '../erp/tasks.js';

const PER_KIND = 5;

/**
 * What can be found, and by whom. `reach` gives the same filter as the kind's own list, or
 * null when the caller cannot open that list at all, so search never shows more than the pages do.
 */
const KINDS = [
  { label: 'Leads', needs: ['crm.read'], Model: Lead, fields: ['name', 'company', 'email', 'phone'], reach: ownFilter, show: (l) => [l.name, l.company, `/app/crm/leads/${l.id}`] },
  { label: 'Deals', needs: ['crm.read'], Model: Deal, fields: ['title'], reach: ownFilter, show: (d) => [d.title, d.stage, `/app/crm/deals/${d.id}`] },
  { label: 'Customers', needs: ['crm.read'], Model: Customer, fields: ['name', 'email', 'phone'], reach: customerFilter, show: (c) => [c.name, c.email, `/app/crm/customers/${c.id}`] },
  {
    label: 'Contacts', needs: ['crm.read'], Model: Contact, fields: ['name', 'email', 'phone'],
    reach: async (req) => (seesAll(req) ? {} : { customerId: { $in: await Customer.distinct('_id', await customerFilter(req)) } }),
    show: (c) => [c.name, c.title || c.email, `/app/crm/customers/${c.customerId}`],
  },
  { label: 'Tickets', needs: ['crm.read'], Model: Ticket, fields: ['number', 'subject'], reach: ticketFilter, show: (t) => [t.subject, t.number, `/app/crm/tickets/${t.id}`] },
  {
    label: 'Quotations', needs: ['crm.read'], Model: Quotation, fields: ['number', 'recipient.name'],
    reach: async (req) => (seesAll(req) ? {} : { dealId: { $in: await Deal.distinct('_id', ownFilter(req)) } }),
    show: (q) => [q.number, q.recipient?.name ?? '', `/app/crm/quotations/${q.id}`],
  },
  { label: 'Projects', needs: ['erp.projects', 'erp.billing'], Model: Project, fields: ['name', 'number'], reach: projectFilter, show: (p) => [p.name, p.number, `/app/erp/projects/${p.id}`] },
  { label: 'Tasks', needs: ['erp.tasks', 'erp.projects'], Model: Task, fields: ['title'], reach: taskFilter, show: (t) => [t.title, '', '/app/erp/tasks'] },
  { label: 'Invoices', needs: ['erp.billing', 'erp.projects'], Model: Invoice, fields: ['number', 'recipient.name'], reach: viaProjects, show: (i) => [i.number ?? 'Draft invoice', i.recipient?.name ?? '', `/app/erp/invoices/${i.id}`] },
  { label: 'Employees', needs: ['hr.manage'], Model: Employee, fields: ['name', 'code', 'email', 'designation'], reach: () => ({}), show: (e) => [e.name, e.designation, `/app/hr/employees/${e.id}`] },
  { label: 'Candidates', needs: ['hr.recruit'], Model: Candidate, fields: ['name', 'email'], reach: () => ({}), show: (c) => [c.name, c.email, `/app/hr/candidates/${c.id}`] },
];

const router = Router();

/** The first few matches of each kind the caller can open. */
router.get('/', validate({ query: z.object({ q: s.text(100).min(2, 'Enter at least 2 characters') }) }), async (req, res) => {
  const { permissions } = req.auth;
  const groups = await Promise.all(
    KINDS.filter((k) => k.needs.some((p) => permissions.includes(p))).map(async ({ label, Model, fields, reach, show }) => {
      const scope = await reach(req);
      if (!scope) return { label, items: [] };
      const found = await Model.find({ $and: [scope, searchFilter(req.valid.query.q, fields)] }).sort('-updatedAt').limit(PER_KIND);
      return {
        label,
        items: found.map((record) => {
          const [title, detail, link] = show(record);
          return { id: record.id, title, detail, link };
        }),
      };
    }),
  );
  res.json({ groups: groups.filter((g) => g.items.length) });
});

export default router;
