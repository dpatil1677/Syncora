import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import mongoose from 'mongoose';
import { afterAll, beforeAll, expect, test } from '@jest/globals';
import { rehearseRestore, restoreBackup, verifyBackup, writeBackup } from '../src/core/backup.js';
import { connect, disconnect, registerCompany } from './helpers.js';

let folder; let file; let target;
beforeAll(async () => {
  await connect();
  folder = mkdtempSync(join(tmpdir(), 'syncora-backup-'));
  file = join(folder, 'a.gz');
  const admin = await registerCompany('Backed Up');
  await admin.post('/crm/leads', { name: 'नमस्ते "quoted"\nline', budget: 9_999_999_999_999 }).expect(201);
  target = await mongoose.createConnection(process.env.TEST_MONGODB_URI, { dbName: `${mongoose.connection.name}_restored` }).asPromise();
});
afterAll(async () => {
  await target.dropDatabase();
  await target.close();
  await disconnect();
  rmSync(folder, { recursive: true });
});
const everything = async ({ db }) => {
  const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
  const out = {};
  for (const name of names) {
    const docs = await db.collection(name).find().sort({ _id: 1 }).toArray();
    if (docs.length) out[name] = docs;
  }
  return mongoose.mongo.BSON.EJSON.stringify(out, { relaxed: false });
};

test('a restored backup is identical, and is never written over existing data', async () => {
  await writeBackup(mongoose.connection, file);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await expect(writeBackup(mongoose.connection, file)).rejects.toThrow(/EEXIST/);
  await restoreBackup(target, file);
  expect(await everything(target)).toBe(await everything(mongoose.connection));
  await expect(restoreBackup(target, file)).rejects.toThrow(/already has data/);
});

test('a damaged or cut-off file is refused', async () => {
  const text = gunzipSync(readFileSync(file)).toString();
  const broken = join(folder, 'b.gz');
  writeFileSync(broken, gzipSync(text.replace('Backed Up', 'Hacked Up')));
  await expect(verifyBackup(broken)).rejects.toThrow(/damaged/);
  writeFileSync(broken, gzipSync(text.split('\n').slice(0, -3).join('\n')));
  await expect(verifyBackup(broken)).rejects.toThrow(/incomplete/);
});

test('a rehearsal restores, compares and cleans up, but never touches an existing copy', async () => {
  const copy = mongoose.connection.getClient().db(`${mongoose.connection.name}_restore_test`);
  const before = await everything(mongoose.connection);
  const { counts } = await rehearseRestore(mongoose.connection, join(folder, 'r1.gz'));
  expect(counts.leads).toBe(1);
  expect(await copy.listCollections().toArray()).toEqual([]);
  expect(await everything(mongoose.connection)).toBe(before);

  await copy.collection('keep').insertOne({ mine: true });
  await expect(rehearseRestore(mongoose.connection, join(folder, 'r2.gz'))).rejects.toThrow(/already has data/);
  expect(await copy.collection('keep').countDocuments()).toBe(1);
  await copy.dropDatabase();
});
