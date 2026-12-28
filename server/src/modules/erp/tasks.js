import { Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit.js';
import { inTransaction } from '../../core/db.js';
import { conflict, notFound } from '../../core/errors.js';
import { lock, notify, person, searchFilter } from '../../core/records.js';
import * as s from '../../core/schemas.js';
import { can, validate } from '../../middleware/index.js';
import { Project, Task } from '../../models/index.js';
import { CLOSED_PROJECT, TASK_PRIORITIES, TASK_STATUSES } from '../../models/erp.js';
import { canRunProject, lockRunning, resolveAssignee, viaProjects } from './access.js';
import { today } from './invoice-view.js';

const taskFields = z.object({
  title: z.string().trim().min(2, 'Enter at least 2 characters').max(150),
  description: s.text(5000).default(''),
  assigneeId: s.objectId,
  dueDate: s.calendarDate.nullable().default(null),
  priority: z.enum(TASK_PRIORITIES).default('normal'),
});

export const presentTask = (t, req) => ({
  id: t.id,
  title: t.title,
  description: t.description,
  assignee: person(t.assigneeId),
  dueDate: t.dueDate,
  overdue: t.status !== 'done' && Boolean(t.dueDate) && t.dueDate < today(req),
  priority: t.priority,
  status: t.status,
  project: t.projectId?.name ? { id: t.projectId.id, name: t.projectId.name, canOpen: canRunProject(req, t.projectId) } : undefined,
});
const refs = [
  { path: 'assigneeId', select: 'name' },
  { path: 'projectId', select: 'name managerId' },
];
const respond = async (task, req) => {
  await task.populate(refs);
  return { task: presentTask(task, req) };
};
const audit = (event, task, metadata) =>
  recordAudit(event, { targetType: 'Task', targetId: task._id, metadata: { name: task.title, ...metadata } });
const notifyAssignee = (req, task) => notify(req, [task.assigneeId], 'erp.assigned', `You were assigned the task ${task.title}.`, '/app/erp/tasks');

/** Own tasks, and those in projects the caller runs. */
export async function taskFilter(req) {
  const own = { assigneeId: req.auth.user._id };
  const running = await viaProjects(req, { running: true });
  return running ? { $or: [own, running] } : own;
}

export const tasks = Router();

tasks.get(
  '/',
  can('erp.tasks', 'erp.projects'),
  validate({
    query: s.pageQuery.extend({
      q: s.text(100).default(''),
      status: z.enum(['open', 'overdue', ...TASK_STATUSES]).optional(),
      who: z.enum(['me', 'everyone']).default('me'),
    }),
  }),
  async (req, res) => {
    const { page, limit, q, status, who } = req.valid.query;
    const byStatus = {
      open: { status: { $ne: 'done' } },
      overdue: { status: { $ne: 'done' }, dueDate: { $ne: null, $lt: today(req) } },
    };
    const filter = {
      $and: [
        who === 'me' ? { assigneeId: req.auth.user._id } : await taskFilter(req),
        searchFilter(q, ['title']),
        status ? (byStatus[status] ?? { status }) : {},
      ],
    };
    const [items, total] = await Promise.all([
      Task.find(filter).sort('-createdAt -_id').skip((page - 1) * limit).limit(limit).populate(refs),
      Task.countDocuments(filter),
    ]);
    res.json({ page, limit, total, items: items.map((t) => presentTask(t, req)) });
  },
);

tasks.post('/', can('erp.projects'), validate({ body: taskFields.extend({ projectId: s.objectId }) }), async (req, res) => {
  const { projectId, ...content } = req.valid.body;
  const task = await inTransaction(async () => {
    const project = await lockRunning(req, projectId);
    const assigneeId = await resolveAssignee(content.assigneeId);
    const [created] = await Task.create([{ ...content, assigneeId, projectId: project._id }]);
    await audit('task.created', created);
    await notifyAssignee(req, created);
    return created;
  });
  res.status(201).json(await respond(task, req));
});

async function findTask(req, id) {
  const task = await Task.findOne({ $and: [{ _id: id }, await taskFilter(req)] });
  if (!task) throw notFound('Task');
  return task;
}

tasks.put('/:id', can('erp.projects'), validate({ params: s.idParams, body: taskFields }), async (req, res) => {
  const task = await inTransaction(async () => {
    const { _id, projectId } = await findTask(req, req.valid.params.id);
    // An assignee who does not run the project gets "not found" here, and can only change the status.
    await lockRunning(req, projectId);
    const found = await Task.findById(_id);
    const previous = found.assigneeId;
    const assigneeId = await resolveAssignee(req.valid.body.assigneeId, previous);
    found.set({ ...req.valid.body, assigneeId });
    await found.save();
    if (!previous.equals(assigneeId)) await notifyAssignee(req, found);
    await audit('task.updated', found);
    return found;
  });
  res.json(await respond(task, req));
});

tasks.patch(
  '/:id/status',
  can('erp.tasks', 'erp.projects'),
  validate({ params: s.idParams, body: z.object({ status: z.enum(TASK_STATUSES) }) }),
  async (req, res) => {
    const { status } = req.valid.body;
    const task = await inTransaction(async () => {
      const { _id, projectId } = await findTask(req, req.valid.params.id);
      await lock(Project, projectId, 'Project');
      const project = await Project.findById(projectId);
      if (CLOSED_PROJECT.includes(project.status)) throw conflict('PROJECT_CLOSED', 'This project is closed, so its tasks cannot change.');
      const found = await Task.findById(_id);
      if (!found) throw notFound('Task');
      if (found.status === status) return found;
      const from = found.status;
      found.status = status;
      await found.save();
      await audit('task.status_changed', found, { from, to: status });
      return found;
    });
    res.json(await respond(task, req));
  },
);

tasks.delete('/:id', can('erp.projects'), validate({ params: s.idParams }), async (req, res) => {
  await inTransaction(async () => {
    const task = await findTask(req, req.valid.params.id);
    await lockRunning(req, task.projectId);
    await Task.deleteOne({ _id: task._id });
    await audit('task.deleted', task);
  });
  res.status(204).end();
});
