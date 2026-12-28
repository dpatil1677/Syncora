import { z } from 'zod';

export const objectId = z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid ID');
export const idParams = z.object({ id: objectId });
export const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254));
export const personName = z.string().trim().min(1, 'Enter a name').max(100);
export const organizationName = z.string().trim().min(2, 'Enter at least 2 characters').max(100);
export const token = z.string().min(20, 'Invalid link').max(100);
export const existingPassword = z.string().min(1, 'Enter your password').max(200);
export const newPassword = z
  .string()
  .min(10, 'Use at least 10 characters')
  // bcrypt ignores everything past 72 bytes, so longer passwords would be silently truncated.
  .refine((p) => Buffer.byteLength(p) <= 72, 'Use at most 72 characters');
export const secondStepCode = z.string().trim().min(6, 'Enter the code').max(20, 'Enter the code');
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const optional = (schema) => z.union([z.literal(''), schema]);
export const httpsUrl = z.url({ protocol: /^https$/, error: 'Enter a full https:// address' }).max(500);
export const phone = z.string().trim().regex(/^[+\d][\d\s()-]{5,19}$/, 'Enter a valid phone number');
export const text = (max) => z.string().trim().max(max, `Use at most ${max} characters`);
export const calendarDate = z.iso.date('Enter a valid date');
export const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Choose a month');
/** Whole minor units. The cap keeps every total inside exact integer range. */
export const MAX_MONEY = 1e13;
export const money = z.int('Enter a valid amount').min(0, 'Enter a valid amount').max(MAX_MONEY, 'This amount is too large');
