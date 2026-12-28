import { Router } from 'express';
import { notFound } from '../../core/errors.js';
import { idParams } from '../../core/schemas.js';
import { validate } from '../../middleware/index.js';
import { Notification } from '../../models/index.js';

const router = Router();

router.get('/', async (req, res) => {
  const mine = { userId: req.auth.user._id };
  const [items, unread] = await Promise.all([
    Notification.find(mine).sort('-createdAt').limit(20),
    Notification.countDocuments({ ...mine, readAt: null }),
  ]);
  res.json({
    unread,
    items: items.map((n) => ({
      id: n.id,
      type: n.type,
      message: n.message,
      link: n.link,
      read: Boolean(n.readAt),
      createdAt: n.createdAt,
    })),
  });
});

router.post('/read-all', async (req, res) => {
  await Notification.updateMany({ userId: req.auth.user._id, readAt: null }, { readAt: new Date() });
  res.status(204).end();
});

router.post('/:id/read', validate({ params: idParams }), async (req, res) => {
  const result = await Notification.updateOne(
    { _id: req.valid.params.id, userId: req.auth.user._id },
    { readAt: new Date() },
  );
  if (!result.matchedCount) throw notFound('Notification');
  res.status(204).end();
});

export default router;
