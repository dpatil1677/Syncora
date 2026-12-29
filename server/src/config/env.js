import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    // 'staging' marks a rehearsal copy: a badge on every page, [Staging] in emails, hidden from search engines.
    APP_STAGE: z.enum(['', 'staging']).default(''),
    // API_PORT wins locally, where tools may set PORT for the web client. Hosts such as Render set PORT.
    API_PORT: z.coerce.number().int().optional(),
    PORT: z.coerce.number().int().default(4000),
    MONGODB_URI: z.string().min(1),
    JWT_SECRET: z.string().min(32, 'must be at least 32 characters (run `npm run setup`)'),
    APP_URL: z.url().transform((u) => new URL(u).origin),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    SMTP_URL: z.union([z.literal(''), z.url({ protocol: /^smtps?$/, error: 'must look like smtps://user:password@host:465' })]).default(''),
    MAIL_FROM: z.string().default('Syncora <no-reply@example.com>'),
    // Optional: receives demo requests and messages from the public site. They are always listed under Platform.
    SALES_EMAIL: z.union([z.literal(''), z.email()]).default(''),
    // Optional: turns on "Sign in with Google".
    GOOGLE_CLIENT_ID: z.string().trim().default(''),
    GOOGLE_CLIENT_SECRET: z.string().trim().default(''),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).default(12),
  })
  .superRefine((env, ctx) => {
    const fail = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
      fail('GOOGLE_CLIENT_ID', 'and GOOGLE_CLIENT_SECRET must be set together');
    }
    if (env.NODE_ENV !== 'production') return;
    if (!env.SMTP_URL) fail('SMTP_URL', 'is required in production');
    if (!env.MAIL_FROM.includes('@') || env.MAIL_FROM.includes('example.com')) fail('MAIL_FROM', 'must be an address your email provider lets you send from');
    // Without a name, MongoDB silently uses a database called "test".
    if (!/^mongodb(\+srv)?:\/\/[^/]+\/[^?]+/.test(env.MONGODB_URI)) fail('MONGODB_URI', 'must include a database name, for example ...mongodb.net/syncora');
    // Keeps the rehearsal copy and the real one away from each other's data.
    const database = env.MONGODB_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/)?.[1] ?? '';
    if (database && database.includes('staging') !== (env.APP_STAGE === 'staging')) {
      fail('MONGODB_URI', env.APP_STAGE ? 'must name a database with "staging" in it, for example ...mongodb.net/syncora_staging' : 'names a staging database, but APP_STAGE is not staging');
    }
    if (!env.APP_URL.startsWith('https://')) fail('APP_URL', 'must use https in production');
    if (env.BCRYPT_ROUNDS < 12) fail('BCRYPT_ROUNDS', 'must be at least 12 in production');
  });

/** Checks settings and fills in defaults. Throws one error that lists every problem. */
export function readEnv(source) {
  // Render provides the service's own address, which is right until there is a custom domain.
  const parsed = schema.safeParse({ ...source, APP_URL: source.APP_URL || source.RENDER_EXTERNAL_URL });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return { ...parsed.data, PORT: parsed.data.API_PORT ?? parsed.data.PORT };
}

export const env = readEnv(process.env);
export const isProduction = env.NODE_ENV === 'production';
