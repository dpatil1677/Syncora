// Usage: npm run super-admin -w server -- person@example.com [--revoke]
import mongoose from 'mongoose';
import { connectDatabase } from '../src/core/db.js';
import { User } from '../src/models/index.js';

const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error('Usage: npm run super-admin -w server -- person@example.com [--revoke]');
  process.exit(1);
}
await connectDatabase();
const isSuperAdmin = flag !== '--revoke';
const user = await User.findOneAndUpdate(
  { email: email.toLowerCase(), emailVerifiedAt: { $ne: null } },
  { isSuperAdmin },
);
console.log(user ? `${email}: super admin ${isSuperAdmin ? 'granted' : 'revoked'}.` : 'No verified account uses that email.');
await mongoose.disconnect();
process.exitCode = user ? 0 : 1;
