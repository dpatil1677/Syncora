// Local MongoDB replica set for development. Data is kept in server/.data/db.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const dbPath = fileURLToPath(new URL('../.data/db', import.meta.url));
mkdirSync(dbPath, { recursive: true });

const replSet = await MongoMemoryReplSet.create({
  replSet: { name: 'syncora', count: 1, storageEngine: 'wiredTiger', ip: '127.0.0.1' },
  instanceOpts: [{ port: 27018, dbPath, storageEngine: 'wiredTiger' }],
});
console.log(`MongoDB ready on ${replSet.getUri('syncora')}`);

const stop = async () => {
  await replSet.stop({ doCleanup: false });
  process.exit(0);
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
