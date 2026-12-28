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
  const { db, client } = connection.connection ?? connection;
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

/** Restores into an empty database only, so it can never overwrite one that is in use. */
export async function restoreBackup(connection, file) {
  const { db } = connection.connection ?? connection;
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (await db.collection(name).findOne({})) throw new Error(`The database "${db.databaseName}" already has data. Restore into a new, empty one.`);
  }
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
