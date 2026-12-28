import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Request context: who is acting, and inside which organization.
 * The tenant plugin reads it to scope every query on tenant-owned collections.
 */
const storage = new AsyncLocalStorage();

export const getContext = () => storage.getStore() ?? {};

// The callbacks are awaited inside run() on purpose. Mongoose queries only execute
// when awaited, so returning one unawaited would run it in the caller's context.
export const runInTenant = (tenantId, fn, extra = {}) =>
  storage.run({ ...getContext(), ...extra, tenantId, unscoped: false }, async () => await fn());

/** Cross-tenant access. Only for sign-in, invitation lookup and platform administration. */
export const runUnscoped = (fn) =>
  storage.run({ ...getContext(), tenantId: undefined, unscoped: true }, async () => await fn());

/** Express variant: everything downstream of next() runs in the given context. */
export const enterContext = (values, next) => storage.run({ ...getContext(), ...values }, next);
