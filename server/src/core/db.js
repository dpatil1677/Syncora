import mongoose from 'mongoose';
import { env } from '../config/env.js';
import * as models from '../models/index.js';

// Queries inside connection.transaction() join the transaction without passing a session around.
mongoose.set('transactionAsyncLocalStorage', true);

export async function connectDatabase(uri = env.MONGODB_URI) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  // Unique indexes enforce business rules, so they must exist before the first request.
  await Promise.all(Object.values(models).map((m) => m.init()));
}

/** Runs fn atomically. Operations inside must be awaited one at a time. */
export const inTransaction = async (fn) => {
  let result;
  await mongoose.connection.transaction(async () => {
    result = await fn();
  });
  return result;
};

export const isDuplicateKey = (err) => err?.code === 11000;
