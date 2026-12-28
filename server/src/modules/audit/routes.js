import { Router } from 'express';
import { pageQuery } from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { AuditLog } from '../../models/index.js';

const router = Router();

router.get('/', can('audit.read'), validate({ query: pageQuery }), async (req, res) => {
  const { page, limit } = req.valid.query;
  const [entries, total] = await Promise.all([
    AuditLog.find()
      .sort('-createdAt -_id')
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('actorId', 'name'),
    AuditLog.countDocuments(),
  ]);
  res.json({
    page,
    limit,
    total,
    items: entries.map((e) => ({
      id: e.id,
      event: e.event,
      actor: e.actorId?.name ?? null,
      metadata: e.metadata ?? null,
      createdAt: e.createdAt,
    })),
  });
});

export default router;
