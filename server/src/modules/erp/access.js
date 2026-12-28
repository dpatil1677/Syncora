import { badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { lock, membersWith } from '../../core/records.js';
import { Project } from '../../models/index.js';
import { CLOSED_PROJECT } from '../../models/erp.js';

/*
 * A project belongs to its manager. erp.projects covers the projects a user manages, and
 * erp.projects.all extends that to every project. erp.billing can read every project, but
 * changes only its billing. erp.tasks covers just the tasks assigned to the user.
 * Records outside a user's reach are reported as not found.
 */
const holds = (req, permission) => req.auth.permissions.includes(permission);

export const runsAll = (req) => holds(req, 'erp.projects') && holds(req, 'erp.projects.all');
export const bills = (req) => holds(req, 'erp.billing');
const runs = (req, project) => holds(req, 'erp.projects') && (runsAll(req) || project.managerId.equals(req.auth.user._id));

export const canOpenProject = (req, project) => bills(req) || runs(req, project);
export const canRunProject = runs;

/** The projects a caller can open, or run with { running: true }. Null means none at all. */
export function projectFilter(req, { running = false } = {}) {
  if (runsAll(req) || (!running && bills(req))) return {};
  return holds(req, 'erp.projects') ? { managerId: req.auth.user._id } : null;
}

/** Limits tasks or invoices to the projects a caller can open or run. */
export async function viaProjects(req, options) {
  const filter = projectFilter(req, options);
  if (!filter) return null;
  return filter.managerId ? { projectId: { $in: await Project.distinct('_id', filter) } } : {};
}

export async function findProject(req, id) {
  const project = await Project.findById(id);
  if (!project || !canOpenProject(req, project)) throw notFound('Project');
  return project;
}

/** Locks a project the caller runs, so changes to its work happen one after the other. */
export async function lockRunning(req, id, { open = true } = {}) {
  const project = await findProject(req, id);
  if (!runs(req, project)) throw forbidden();
  await lock(Project, project._id, 'Project');
  const current = await Project.findById(project._id);
  if (open && CLOSED_PROJECT.includes(current.status)) {
    throw conflict('PROJECT_CLOSED', 'This project is closed. Reopen it first.');
  }
  return current;
}

/** Resolves who manages a project. Only erp.projects.all may choose someone else. */
export async function resolveManager(req, requested, current) {
  const fallback = current ?? req.auth.user._id;
  if (!requested || fallback.equals(requested)) return fallback;
  if (!runsAll(req)) throw forbidden('CANNOT_REASSIGN', 'Ask an administrator to change the project manager.');
  const [member] = await membersWith('erp.projects', { userId: requested });
  if (!member) throw badRequest('INVALID_MANAGER', 'Choose an active member who can manage projects.');
  return member.userId._id;
}

export async function resolveAssignee(requested, current) {
  if (current?.equals(requested)) return current;
  const [member] = await membersWith('erp.tasks', { userId: requested });
  if (!member) throw badRequest('INVALID_ASSIGNEE', 'Choose an active member who can be given tasks.');
  return member.userId._id;
}
