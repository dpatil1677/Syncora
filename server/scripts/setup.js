// Creates server/.env with a random JWT secret and downloads the local MongoDB binary.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { MongoBinary } from 'mongodb-memory-server';

const at = (path) => new URL(path, import.meta.url);

if (existsSync(at('../.env'))) {
  console.log('server/.env already exists, leaving it unchanged.');
} else {
  const secret = randomBytes(48).toString('base64url');
  const content = readFileSync(at('../.env.example'), 'utf8').replace(/^JWT_SECRET=$/m, `JWT_SECRET=${secret}`);
  writeFileSync(at('../.env'), content, { mode: 0o600 });
  console.log('Created server/.env');
}

console.log('Preparing local MongoDB (downloaded once)...');
await MongoBinary.getPath();
console.log('Ready. Start everything with `npm run dev`.');
