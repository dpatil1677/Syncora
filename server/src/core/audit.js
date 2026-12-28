import { AuditLog } from '../models/index.js';
import { getContext } from './context.js';

/** Records a change in the current organization's audit log. Never pass secrets in metadata. */
export async function recordAudit(event, { targetType, targetId, metadata, actorId } = {}) {
  const context = getContext();
  await AuditLog.create([{ event, actorId: actorId ?? context.actorId, ip: context.ip, targetType, targetId, metadata }]);
}
