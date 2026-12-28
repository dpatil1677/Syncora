import { runInTenant, runUnscoped } from '../../core/context.js';
import { inTransaction } from '../../core/db.js';
import { Activity, Notification } from '../../models/index.js';

const BATCH = 100;

/** Notifies assignees when their activities fall due. Safe to run on several instances. */
export async function sendDueReminders(now = new Date()) {
  const due = await runUnscoped(() =>
    Activity.find({ remindedAt: null, completedAt: null, type: { $ne: 'note' }, dueAt: { $lte: now } })
      .sort('dueAt')
      .limit(BATCH),
  );
  for (const { _id, organizationId } of due) {
    await runInTenant(organizationId, () =>
      inTransaction(async () => {
        const claimed = await Activity.findOneAndUpdate(
          { _id, remindedAt: null, completedAt: null, dueAt: { $lte: now } },
          { remindedAt: now },
        );
        if (!claimed) return;
        const [kind, id] = Object.entries({ leads: claimed.leadId, deals: claimed.dealId, customers: claimed.customerId }).find(
          ([, value]) => value,
        );
        await Notification.create([
          {
            userId: claimed.assigneeId,
            type: 'crm.reminder',
            message: `Due now: ${claimed.subject}`,
            link: `/app/crm/${kind}/${id}`,
          },
        ]);
      }),
    );
  }
}

export function startReminders(intervalMs = 60_000) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await sendDueReminders();
    } catch (err) {
      console.error('Reminders failed:', err.message);
    } finally {
      running = false;
    }
  }, intervalMs);
  return () => clearInterval(timer);
}
