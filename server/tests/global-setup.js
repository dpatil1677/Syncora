import { MongoMemoryReplSet } from 'mongodb-memory-server';

export default async function globalSetup() {
  globalThis.__REPLSET__ = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.TEST_MONGODB_URI = globalThis.__REPLSET__.getUri();
}
