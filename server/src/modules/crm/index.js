import { Router } from 'express';
import { can } from '../../middleware/index.js';
import { person, salesPeople, seesAll } from './access.js';
import activities from './activities.js';
import { contacts, customers } from './customers.js';
import deals from './deals.js';
import leadImport, { importBody } from './lead-import.js';
import leads from './leads.js';
import quotationRoutes from './quotations.js';
import reports from './reports.js';
import tickets from './tickets.js';

/** Reading needs crm.read here. Each write route also checks crm.write. */
export default function crmRoutes(limiters) {
  const router = Router();
  router.use(can('crm.read'));

  /** People the caller may assign records to. */
  router.get('/owners', async (req, res) => {
    const members = await salesPeople(seesAll(req) ? {} : { userId: req.auth.user._id });
    res.json({ items: members.map((m) => person(m.userId)).sort((a, b) => a.name.localeCompare(b.name)) });
  });

  router.use('/leads/import', importBody, leadImport);
  router.use('/leads', leads);
  router.use('/customers', customers);
  router.use('/contacts', contacts);
  router.use('/deals', deals);
  router.use('/activities', activities);
  router.use('/quotations', quotationRoutes(limiters));
  router.use('/tickets', tickets);
  router.use('/reports', reports);
  return router;
}
