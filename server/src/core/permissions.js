/**
 * Permissions that the API enforces today. A business module adds its own entries here
 * and grants them to the built-in roles below when it ships.
 */
export const PERMISSIONS = {
  'organization.update': { group: 'Organization', label: 'Edit organization settings' },
  'audit.read': { group: 'Organization', label: 'View the audit log' },
  'data.export': { group: 'Organization', label: 'Download the lists they can see as CSV files' },
  'members.read': { group: 'People', label: 'View members' },
  'members.invite': { group: 'People', label: 'Invite members and manage invitations' },
  'members.manage': { group: 'People', label: 'Change roles and deactivate members' },
  'roles.read': { group: 'People', label: 'View roles' },
  'roles.manage': { group: 'People', label: 'Create, edit and delete custom roles' },
  'departments.read': { group: 'Departments', label: 'View departments' },
  'departments.manage': { group: 'Departments', label: 'Create, edit and delete departments' },
  'crm.read': { group: 'CRM', label: 'View assigned leads, deals and customers' },
  'crm.write': { group: 'CRM', label: 'Add and edit assigned leads, deals and customers' },
  'crm.all': { group: 'CRM', label: 'Extend CRM access to everyone’s records, and reassign them' },
  'erp.tasks': { group: 'ERP', label: 'View and update tasks assigned to them' },
  'erp.projects': { group: 'ERP', label: 'Create projects from won deals, and run the ones they manage' },
  'erp.projects.all': { group: 'ERP', label: 'Extend project access to everyone’s projects, and reassign them' },
  'erp.billing': { group: 'ERP', label: 'View all projects, approve milestones, issue invoices and record payments' },
  'erp.expenses': { group: 'ERP', label: 'Submit expenses, and view their own and those of projects they manage' },
  'erp.expenses.approve': { group: 'ERP', label: 'View every expense, and approve or reject them' },
  'erp.reports': { group: 'ERP', label: 'View financial reports' },
  'hr.self': { group: 'HR', label: 'View their own employee record, record attendance, request leave, and decide requests of people who report to them' },
  'hr.manage': { group: 'HR', label: 'View and edit every employee record, and decide everyone’s attendance and leave requests' },
  'hr.recruit': { group: 'HR', label: 'Manage jobs, candidates, interviews and offer letters' },
  'hr.salary': { group: 'HR', label: 'View and set salaries, and prepare payroll' },
  'hr.payroll.approve': { group: 'HR', label: 'View payroll, and approve it or send it back' },
};

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS);
export const ORG_ADMIN = 'organization_admin';

// Anyone on staff can be given project tasks, and has their own attendance and leave.
const staff = ['departments.read', 'erp.tasks', 'hr.self'];
const manager = [...staff, 'members.read'];

/**
 * Built-in roles. Their permissions are read from here, not from the database, so
 * existing organizations pick up new module permissions without a migration.
 */
export const SYSTEM_ROLES = {
  [ORG_ADMIN]: {
    name: 'Organization admin',
    description: 'Full access to the organization, its people and its modules.',
    permissions: ALL_PERMISSIONS,
  },
  sales_manager: {
    name: 'Sales manager',
    description: 'Runs the sales team and its pipeline.',
    permissions: [...manager, 'data.export', 'crm.read', 'crm.write', 'crm.all'],
  },
  sales_executive: {
    name: 'Sales executive',
    description: 'Works assigned leads, deals and tickets.',
    permissions: [...staff, 'crm.read', 'crm.write'],
  },
  hr_manager: {
    name: 'HR manager',
    description: 'Manages recruitment, employees, attendance, leave and payroll preparation.',
    permissions: [...manager, 'data.export', 'members.invite', 'roles.read', 'departments.manage', 'hr.manage', 'hr.recruit', 'hr.salary'],
  },
  project_manager: {
    name: 'Project manager',
    description: 'Plans projects, assignments and milestones.',
    permissions: [...manager, 'data.export', 'erp.projects', 'erp.expenses'],
  },
  finance_manager: {
    name: 'Finance manager',
    description: 'Handles invoices, payments, expenses and payroll approval.',
    permissions: [...manager, 'data.export', 'erp.billing', 'erp.expenses', 'erp.expenses.approve', 'erp.reports', 'hr.payroll.approve'],
  },
  employee: {
    name: 'Employee',
    description: 'Access to their own work and records.',
    permissions: staff,
  },
};

export function permissionsOf(role) {
  if (!role) return [];
  if (role.systemKey) return SYSTEM_ROLES[role.systemKey]?.permissions ?? [];
  return role.permissions.filter((p) => p in PERMISSIONS);
}

export const covers = (held, wanted) => wanted.every((p) => held.includes(p));
