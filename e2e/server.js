// Runs the built web app and the API on one address with a temporary database, for the browser tests.
// It never touches the development database. `/test-mail` hands the tests the links that would be emailed.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const database = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
Object.assign(process.env, {
  NODE_ENV: 'test',
  MONGODB_URI: database.getUri('syncora_e2e'),
  JWT_SECRET: randomBytes(48).toString('hex'),
  APP_URL: `http://localhost:${PORT}`,
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  BCRYPT_ROUNDS: '4',
});
const { connectDatabase } = await import('../server/src/core/db.js');
const { outbox } = await import('../server/src/core/mailer.js');
const { createApp } = await import('../server/src/app.js');
await connectDatabase();
// The pictures on the public site show the sample companies.
if (process.env.E2E_SAMPLE_DATA) {
  await import('../server/scripts/seed.js'); // disconnects when it is done
  await connectDatabase();
}

const web = fileURLToPath(new URL('../client/dist', import.meta.url));
const app = express();
// The same content policy as in production, except that this address has no HTTPS.
app.use(helmet({ contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'https:'], 'upgrade-insecure-requests': null } } }));
app.get('/test-mail', (req, res) => {
  const mail = outbox.findLast((m) => m.to === req.query.to);
  res.status(mail ? 200 : 404).json(mail ? { subject: mail.subject, token: mail.token } : {});
});
app.post('/test-super-admin', async (req, res) => {
  const { User } = await import('../server/src/models/index.js');
  await User.updateOne({ email: req.query.email }, { isSuperAdmin: true });
  res.sendStatus(204);
});
const api = createApp({ rateLimiting: false });
app.use((req, res, next) => (req.path.startsWith('/api') ? api(req, res, next) : next()));
app.use(express.static(web, { index: false }));
app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: web }));
app.listen(PORT, () => console.log(`Test server on ${PORT}`));

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => database.stop().finally(() => process.exit(0)));
