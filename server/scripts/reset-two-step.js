// For someone who lost both their phone and their recovery codes. Check who is asking first, outside email.
// Usage: npm run reset-two-step -w server -- person@example.com
import mongoose from 'mongoose';
import { connectDatabase } from '../src/core/db.js';
import { Session, User } from '../src/models/index.js';

const [email] = process.argv.slice(2);
if (!email) {
  console.error('Usage: npm run reset-two-step -w server -- person@example.com');
  process.exit(1);
}
await connectDatabase();
const user = await User.findOneAndUpdate({ email: email.toLowerCase(), 'twoStep.enabledAt': { $ne: null } }, { $unset: { twoStep: 1 } });
if (user) await Session.updateMany({ userId: user._id, revokedAt: null }, { revokedAt: new Date() });
console.log(user ? `${email}: two-step verification is off, and every session was ended.` : 'No account with two-step verification uses that email.');
await mongoose.disconnect();
process.exitCode = user ? 0 : 1;
