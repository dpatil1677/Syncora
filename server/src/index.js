import mongoose from 'mongoose';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase } from './core/db.js';
import { startReminders } from './modules/crm/reminders.js';

await connectDatabase();
const server = createApp().listen(env.PORT, (err) => {
  if (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log(`Syncora API ready on port ${env.PORT} for ${env.APP_URL}`);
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
