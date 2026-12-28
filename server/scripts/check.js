// Checks the settings, prepares the database and signs in to the mail server, without starting the app.
// Usage: npm run check -w server [-- --email you@example.com]
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';

const { values } = parseArgs({ options: { email: { type: 'string' } } });
let failed = false;
const step = async (name, fn) => {
  try {
    console.log(`ok      ${name}: ${await fn()}`);
  } catch (err) {
    failed = true;
    console.error(`FAILED  ${name}: ${err.message}`);
  }
};

let env;
await step('Settings', async () => {
  ({ env } = await import('../src/config/env.js'));
  return `${env.NODE_ENV}, ${env.APP_URL}`;
});
if (!env) process.exit(1);

const { connectDatabase, inTransaction } = await import('../src/core/db.js');
const { Organization } = await import('../src/models/index.js');
const { sendTest, verifyMail } = await import('../src/core/mailer.js');

await step('Database', async () => {
  await connectDatabase(); // also creates missing collections and indexes
  const { version } = await mongoose.connection.db.admin().serverInfo();
  return `connected to "${mongoose.connection.name}" on MongoDB ${version}, indexes ready`;
});
if (mongoose.connection.readyState === 1) {
  await step('Transactions', async () => {
    await inTransaction(() => Organization.exists({}));
    return 'supported';
  });
}
if (env.SMTP_URL) {
  await step('Email', async () => {
    await verifyMail();
    if (!values.email) return 'signed in to the mail server. Add -- --email you@example.com to send a test message.';
    if (!(await sendTest(values.email))) throw new Error('the server refused the test message');
    return `test message accepted for ${values.email}. Check that it arrives, and not as spam.`;
  });
} else {
  console.log('skipped Email: SMTP_URL is empty, so messages are only printed');
}

await mongoose.disconnect();
process.exit(failed ? 1 : 0);
