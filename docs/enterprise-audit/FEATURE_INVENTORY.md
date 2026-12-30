# Feature inventory

190 API routes ([list](API_DOCUMENTATION.md)), 25 permissions and 7 built-in roles ([matrix](ROLE_PERMISSION_MATRIX.md)). "New" marks what this audit added.

| Module | Features | Tests |
|---|---|---|
| Accounts | Sign-up, email verification, sign-in, password reset, sessions list, Google sign-in, **new:** two-step verification | `auth`, `google`, `two-step` |
| Organization | Profile, time zone, currency, working days, departments, custom roles, members, invitations, switching workspaces, **new:** work handover, required two-step verification | `access`, `tenant`, `bulk-work` |
| Oversight | Audit log, notifications, dashboard with a personal Today list, **new:** search, filters, CSV export | `export-search` |
| CRM | Leads, deals with next steps and overdue warnings, quotations with PDF and email, activities with reminders, customers, contacts, tickets, sales report, **new:** lead import | `crm`, `crm-support`, `bulk-work` |
| ERP | Projects, milestones, tasks, invoices with PDF, part payments and reversals, expenses with approval, financial report | `erp`, `erp-finance` |
| HR | Employees and onboarding, attendance and corrections, leave with allowances and holidays, availability calendar, own profile | `hr`, `leave-limits` |
| Recruitment | Jobs, candidates, interviews, PDF offers, hiring | `recruitment` |
| Payroll | Salaries, monthly payroll with approval, PDF slips | `payroll` |
| Platform | List, suspend and reactivate organizations, requests from the public site | `access`, `enquiries` |
| Public site | 29 pages, demo requests, contact messages, trial sign-up | `enquiries`, `site.spec` |
| Operations | Health check, settings check, clean shutdown, **new:** JSON logs with request IDs, backup and restore, load check | `config`, `backup` |

Partly built or missing features are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
