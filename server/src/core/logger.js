import { env, isProduction } from '../config/env.js';
import { getContext } from './context.js';

/**
 * One line per event. Production writes JSON, which hosting log viewers can search and alert on.
 * Callers pass only what is safe to keep: never request bodies, tokens, passwords or pay.
 */
function write(level, message, fields = {}) {
  if (env.NODE_ENV === 'test' && level === 'info') return;
  const { requestId, tenantId, actorId } = getContext();
  const { err, ...rest } = fields;
  const entry = {
    time: new Date().toISOString(),
    level,
    message,
    requestId,
    organizationId: tenantId && String(tenantId),
    userId: actorId && String(actorId),
    ...rest,
    ...(err && { error: err.message, stack: err.stack }),
  };
  const out = level === 'error' ? console.error : console.log;
  if (isProduction) out(JSON.stringify(entry));
  else out(`${level === 'error' ? 'ERROR ' : ''}${message}`, ...(Object.keys(rest).length ? [rest] : []), ...(err ? [err] : []));
}

export const log = {
  info: (message, fields) => write('info', message, fields),
  error: (message, fields) => write('error', message, fields),
};
