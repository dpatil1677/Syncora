import mongoose from 'mongoose';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase } from './core/db.js';
import { log } from './core/logger.js';
import { startReminders } from './modules/crm/reminders.js';

// Unknown state: record why, then let the host start a clean process.
for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, (err) => {
    log.error(event, { err: err instanceof Error ? err : new Error(String(err)) });
    process.exit(1);
  });
}
mongoose.connection.on('disconnected', () => log.error('Database disconnected'));
mongoose.connection.on('reconnected', () => log.info('Database reconnected'));

await connectDatabase();
const server = createApp().listen(env.PORT, (err) => {
  if (err) {
    log.error('Could not start', { err });
    process.exit(1);
  }
  log.info(`Syncora API ready on port ${env.PORT} for ${env.APP_URL}`);
});
const stopReminders = startReminders();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopReminders();
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
    server.closeIdleConnections();
    // Hosts kill the process after a while anyway. Leaving first keeps the exit clean.
    setTimeout(() => process.exit(1), 20_000).unref();
  });
}
