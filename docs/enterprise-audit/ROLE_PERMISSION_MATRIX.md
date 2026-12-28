# Roles and permissions

Generated from `server/src/core/permissions.js` by `npm run docs:api -w server`. 25 permissions, 7 built-in roles. Do not edit by hand.

| Permission | Allows | Organization admin | Sales manager | Sales executive | HR manager | Project manager | Finance manager | Employee |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `organization.update` | Edit organization settings | Yes | – | – | – | – | – | – |
| `audit.read` | View the audit log | Yes | – | – | – | – | – | – |
| `data.export` | Download the lists they can see as CSV files | Yes | Yes | – | Yes | Yes | Yes | – |
| `members.read` | View members | Yes | Yes | – | Yes | Yes | Yes | – |
| `members.invite` | Invite members and manage invitations | Yes | – | – | Yes | – | – | – |
| `members.manage` | Change roles and deactivate members | Yes | – | – | – | – | – | – |
| `roles.read` | View roles | Yes | – | – | Yes | – | – | – |
| `roles.manage` | Create, edit and delete custom roles | Yes | – | – | – | – | – | – |
| `departments.read` | View departments | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `departments.manage` | Create, edit and delete departments | Yes | – | – | Yes | – | – | – |
| `crm.read` | View assigned leads, deals and customers | Yes | Yes | Yes | – | – | – | – |
| `crm.write` | Add and edit assigned leads, deals and customers | Yes | Yes | Yes | – | – | – | – |
| `crm.all` | Extend CRM access to everyone’s records, and reassign them | Yes | Yes | – | – | – | – | – |
| `erp.tasks` | View and update tasks assigned to them | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `erp.projects` | Create projects from won deals, and run the ones they manage | Yes | – | – | – | Yes | – | – |
| `erp.projects.all` | Extend project access to everyone’s projects, and reassign them | Yes | – | – | – | – | – | – |
| `erp.billing` | View all projects, approve milestones, issue invoices and record payments | Yes | – | – | – | – | Yes | – |
| `erp.expenses` | Submit expenses, and view their own and those of projects they manage | Yes | – | – | – | Yes | Yes | – |
| `erp.expenses.approve` | View every expense, and approve or reject them | Yes | – | – | – | – | Yes | – |
| `erp.reports` | View financial reports | Yes | – | – | – | – | Yes | – |
| `hr.self` | View their own employee record, record attendance, request leave, and decide requests of people who report to them | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `hr.manage` | View and edit every employee record, and decide everyone’s attendance and leave requests | Yes | – | – | Yes | – | – | – |
| `hr.recruit` | Manage jobs, candidates, interviews and offer letters | Yes | – | – | Yes | – | – | – |
| `hr.salary` | View and set salaries, and prepare payroll | Yes | – | – | Yes | – | – | – |
| `hr.payroll.approve` | View payroll, and approve it or send it back | Yes | – | – | – | – | Yes | – |

- **Custom roles** hold any set of these. Nobody can grant a permission they do not have.
- **Reach:** a permission opens the pages. Within them, people without the wider permission (`crm.all`, `erp.projects.all`, `hr.manage`) see only records that are theirs. Anything else answers 404.
- **Separation of duties:** nobody approves their own expense, leave or payroll, or sets their own salary, unless no one else can.
- **Platform super admin** is separate from every organization role. It lists organizations and can suspend or reactivate them, and cannot open their records.
- **Proof:** `tests/route-sweep.test.js` calls every route signed out and as each role, and fails if a new route is left unguarded.
