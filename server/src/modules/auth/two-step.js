import { conflict, badRequest, HttpError, unauthorized } from '../../core/errors.js';
import { sendTwoStepChanged } from '../../core/mailer.js';
import { hashToken, verifyPassword } from '../../core/tokens.js';
import { enrolmentUri, matchingStep, newRecoveryCode, newSecret, seal, toBase32, unseal } from '../../core/totp.js';
import { User } from '../../models/index.js';
import { revokeSessions } from './service.js';

const RECOVERY_CODES = 10;
const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60_000;

const wrongCode = () => unauthorized('WRONG_CODE', 'That code is not right, or was already used. Try the newest one.');
const load = (id) => User.findById(id).select('+passwordHash +twoStep.secret +twoStep.pendingSecret +twoStep.recoveryHashes');

async function checkPassword(user, password) {
  if (await verifyPassword(password, user.passwordHash)) return;
  throw badRequest('WRONG_PASSWORD', 'Your password is incorrect.', [{ field: 'password', message: 'This password is incorrect' }]);
}

/**
 * Accepts a current code or an unused recovery code, each once. Failures are counted on the
 * account, so guessing from many addresses at once does not help.
 */
export async function useCode(userId, input) {
  const code = input.trim().toLowerCase().replace(/\s/g, '');
  const windowStart = new Date(Date.now() - FAILURE_WINDOW);
  await User.updateOne({ _id: userId, 'twoStep.failedSince': { $lt: windowStart } }, { 'twoStep.failures': 0, 'twoStep.failedSince': null });
  // Counted before checking, so parallel guesses cannot slip past the limit.
  const counted = await User.updateOne(
    { _id: userId, 'twoStep.failures': { $not: { $gte: MAX_FAILURES } } },
    { $inc: { 'twoStep.failures': 1 }, $min: { 'twoStep.failedSince': new Date() } },
  );
  if (!counted.matchedCount) throw new HttpError(429, 'TOO_MANY_CODES', 'Too many wrong codes. Wait 15 minutes, then try again.');

  const { twoStep } = await load(userId);
  const accepted = { 'twoStep.failures': 0, 'twoStep.failedSince': null };
  if (/^\d{6}$/.test(code)) {
    const secret = unseal(twoStep.secret);
    const step = secret && matchingStep(secret, code);
    // Only a later step than the last one used counts, so a code that was seen cannot be replayed.
    const used = step && (await User.updateOne({ _id: userId, 'twoStep.lastStep': { $lt: step } }, { ...accepted, 'twoStep.lastStep': step }));
    if (used?.modifiedCount) return;
  } else {
    const hash = hashToken(code);
    const used = await User.updateOne({ _id: userId, 'twoStep.recoveryHashes': hash }, { $set: accepted, $pull: { 'twoStep.recoveryHashes': hash } });
    if (used.modifiedCount) return;
  }
  throw wrongCode();
}

/** Starts setup. Nothing changes for sign-in until a first code proves that the app works. */
export async function beginSetup(userId, password) {
  const user = await load(userId);
  await checkPassword(user, password);
  if (user.twoStep.enabledAt) throw conflict('TWO_STEP_ON', 'Two-step verification is already on.');
  const secret = newSecret();
  await User.updateOne({ _id: userId }, { 'twoStep.pendingSecret': seal(secret) });
  return { secret: toBase32(secret), uri: enrolmentUri(secret, user.email) };
}

export async function finishSetup(user, session, code) {
  const { twoStep } = await load(user._id);
  const secret = twoStep.pendingSecret && unseal(twoStep.pendingSecret);
  if (!secret) throw badRequest('SETUP_EXPIRED', 'Start the setup again.');
  const step = matchingStep(secret, code.replace(/\s/g, ''));
  if (step === null) throw badRequest('WRONG_CODE', 'That code is not right. Check the time on your phone, then enter the newest code.', [{ field: 'code', message: 'This code is not right' }]);
  const recoveryCodes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
  const { modifiedCount } = await User.updateOne(
    { _id: user._id, 'twoStep.enabledAt': null },
    { twoStep: { secret: twoStep.pendingSecret, enabledAt: new Date(), lastStep: step, failures: 0, recoveryHashes: recoveryCodes.map(hashToken) } },
  );
  if (!modifiedCount) throw conflict('TWO_STEP_ON', 'Two-step verification is already on.');
  // Other devices signed in with the password alone.
  await revokeSessions(user._id, { _id: { $ne: session._id } });
  sendTwoStepChanged(user, true);
  return { recoveryCodes };
}

export async function turnOff(user, { password, code }) {
  const full = await load(user._id);
  if (!full.twoStep.enabledAt) throw conflict('TWO_STEP_OFF', 'Two-step verification is not on.');
  await checkPassword(full, password);
  await useCode(user._id, code);
  await User.updateOne({ _id: user._id }, { $unset: { twoStep: 1 } });
  sendTwoStepChanged(user, false);
}
