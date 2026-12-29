import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
const FORMAT = 'syncora-backup-1';
const BATCH = 500;

/**
 * Copies a whole database into one compressed file: a header, every document, then the counts and a
 * checksum. All collections are read as of the same moment, so an invoice and its payments always match.
 */
export async function writeBackup(connection, file) {
  const { db } = connection;
  const client = connection.client ?? connection.getClient();
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
  const session = client.startSession({ snapshot: true });
  const counts = {};
  const hash = createHash('sha256');
  const line = (value) => {
    const text = `${EJSON.stringify(value, { relaxed: false })}\n`;
    hash.update(text);
    return text;
  };
  async function* lines() {
    yield line({ format: FORMAT, database: db.databaseName, createdAt: new Date() });
    for (const name of names) {
      counts[name] = 0;
      for await (const doc of db.collection(name).find({}, { session, batchSize: BATCH }).sort({ _id: 1 })) {
        counts[name] += 1;
        yield line({ c: name, d: doc });
      }
    }
    yield `${JSON.stringify({ end: true, counts, sha256: hash.digest('hex') })}\n`;
  }
  try {
    // 0600: the file holds personal and salary data.
    await pipeline(Readable.from(lines()), createGzip(), createWriteStream(file, { mode: 0o600, flags: 'wx' }));
  } finally {
    await session.endSession();
  }
  return counts;
}

/** Reads a file to its end and checks it is complete and unchanged. onDoc receives each document. */
async function readBackup(file, onDoc = async () => {}) {
  const hash = createHash('sha256');
  const seen = {};
  let first = true;
  let end = null;
  const input = createReadStream(file).pipe(createGunzip());
  for await (const text of createInterface({ input, crlfDelay: Infinity })) {
    if (end) throw new Error('The backup has data after its end.');
    if (text.startsWith('{"end":true')) {
      end = JSON.parse(text);
      continue;
    }
    hash.update(`${text}\n`);
    const entry = EJSON.parse(text, { relaxed: false });
    if (first) {
      if (entry.format !== FORMAT) throw new Error('This is not a Syncora backup.');
      first = false;
      continue;
    }
    seen[entry.c] = (seen[entry.c] ?? 0) + 1;
    await onDoc(entry.c, entry.d);
  }
  if (!end) throw new Error('The backup is incomplete.');
  if (hash.digest('hex') !== end.sha256) throw new Error('The backup was damaged or changed.');
  return end.counts;
}

export const verifyBackup = (file) => readBackup(file);

async function refuseIfUsed(db) {
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (await db.collection(name).findOne({})) throw new Error(`The database "${db.databaseName}" already has data. Restore into a new, empty one.`);
  }
}
const connectionTo = (connection, db) => ({ db, client: connection.getClient() });

/** Restores into an empty database only, so it can never overwrite one that is in use. */
export async function restoreBackup(connection, file) {
  const { db } = connection;
  await refuseIfUsed(db);
  // Checked in full before the first write.
  const counts = await verifyBackup(file);
  let batch = [];
  let current = null;
  const flush = async () => {
    if (batch.length) await db.collection(current).insertMany(batch, { ordered: false });
    batch = [];
  };
  await readBackup(file, async (name, doc) => {
    if (name !== current || batch.length >= BATCH) await flush();
    current = name;
    batch.push(doc);
  });
  await flush();
  for (const [name, count] of Object.entries(counts)) {
    const found = await db.collection(name).countDocuments();
    if (found !== count) throw new Error(`${name} has ${found} records instead of ${count}.`);
  }
  return counts;
}

/** One checksum over every document, in a fixed order. */
async function fingerprint(file) {
  const hash = createHash('sha256');
  await readBackup(file, async (name, doc) => void hash.update(`${name}${EJSON.stringify(doc, { relaxed: false })}`));
  return hash.digest('hex');
}

/**
 * Proves that a restore works: saves the database, loads the copy next to it as <name>_restore_test,
 * saves that too and compares the two. Then empties the test copy. The original is only read.
 */
export async function rehearseRestore(connection, file) {
  const started = Date.now();
  const db = connection.getClient().db(`${connection.name}_restore_test`);
  // Checked before the clean-up is armed, so only what this run put there is ever removed.
  await refuseIfUsed(db);
  await writeBackup(connection, file);
  const counts = await verifyBackup(file);
  try {
    await restoreBackup(connectionTo(connection, db), file);
    await writeBackup(connectionTo(connection, db), `${file}.copy`);
    const [before, after] = [await fingerprint(file), await fingerprint(`${file}.copy`)];
    if (before !== after) throw new Error('The restored copy differs from the original.');
  } finally {
    for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) await db.dropCollection(name);
  }
  return { counts, seconds: Math.round((Date.now() - started) / 1000) };
}
