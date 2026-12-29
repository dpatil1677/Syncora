import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { sendEnquiry } from '../../core/mailer.js';
import { addDays } from '../../core/money.js';
import * as s from '../../core/schemas.js';
import { validate } from '../../middleware/index.js';
import { Enquiry } from '../../models/index.js';

export const TEAM_SIZES = ['1-10', '11-50', '51-200', '200+'];
export const INTERESTS = ['sales', 'projects', 'finance', 'people', 'payroll', 'recruitment'];
export const DEMO_TIMES = ['morning', 'afternoon', 'evening'];

const isTimezone = (value) => {
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone: value }));
  } catch {
    return false;
  }
};
const today = () => new Date().toISOString().slice(0, 10);

const person = {
  name: s.personName,
  email: s.email,
  company: s.organizationName,
  phone: s.optional(s.phone).default(''),
  // People never see this field. Programs that fill in every field do.
  website: z.string().max(500).default(''),
};
const body = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('contact'), ...person, message: s.text(2000).min(1, 'Write your message') }),
  z.object({
    kind: z.literal('demo'),
    ...person,
    teamSize: z.enum(TEAM_SIZES, 'Choose your team size'),
    interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length).default([]),
    message: s.text(2000).default(''),
    // A day of slack, because it can already be tomorrow, or still be yesterday, where the visitor is.
    preferredDate: s.calendarDate.refine((d) => d >= addDays(today(), -1) && d <= addDays(today(), 91), 'Choose a day in the next 90 days'),
    preferredTime: z.enum(DEMO_TIMES, 'Choose a time of day'),
    timezone: z.string().max(60).refine(isTimezone, 'Unknown time zone'),
  }),
]);

/** Requests from the public site. Anyone can send one, and only platform administrators can read them. */
export default function enquiryRoutes(limiters) {
  const router = Router();
  router.post('/', limiters.enquiry, validate({ body }), async (req, res) => {
    const { website, ...details } = req.valid.body;
    if (!website) {
      await Enquiry.create(details);
      // Not awaited: the request is saved, whatever happens to the email.
      if (env.SALES_EMAIL) sendEnquiry({ ...details, lines: describe(details) });
    }
    res.status(201).json({ message: 'Your request has arrived.' });
  });
  return router;
}

const describe = (e) =>
  [
    ['Name', e.name],
    ['Company', e.company],
    ['Email', e.email],
    ['Phone', e.phone],
    ['Team size', e.teamSize],
    ['Interested in', e.interests?.join(', ')],
    ['Preferred time', e.preferredDate && `${e.preferredDate}, ${e.preferredTime} (${e.timezone})`],
    ['Message', e.message],
  ].flatMap(([label, value]) => (value ? [`${label}: ${value}`] : []));
