// Usage: npm run backup  -w server -- /safe/place/syncora.backup.gz
//        npm run backup  -w server -- --verify /safe/place/syncora.backup.gz
//        MONGODB_URI=<new empty database> npm run restore -w server -- /safe/place/syncora.backup.gz
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { restoreBackup, verifyBackup, writeBackup } from '../src/core/backup.js';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { verify: { type: 'boolean' }, restore: { type: 'boolean' } } });
const total = (counts) => `${Object.values(counts).reduce((a, b) => a + b, 0)} records in ${Object.keys(counts).length} collections`;
const file = positionals[0] && resolve(process.env.INIT_CWD ?? '.', positionals[0]);
try {
  if (!file) throw new Error('Give the path of the backup file.');
  if (values.verify) {
    console.log(`The backup is complete: ${total(await verifyBackup(file))}.`);
  } else {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set.');
    // Not the app's own connection, which would create indexes and collections first.
    const connection = await mongoose.createConnection(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false }).asPromise();
    if (values.restore) {
      console.log(`Restored ${total(await restoreBackup(connection, file))} into "${connection.name}". Now run \`npm run check -w server\` on it, which adds the indexes.`);
    } else {
      await writeBackup(connection, file);
      console.log(`Saved ${total(await verifyBackup(file))} to ${file}. It holds personal and salary data: store it encrypted.`);
    }
    await connection.close();
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
await mongoose.disconnect();
