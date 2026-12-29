# API documentation

Generated from the source by `npm run docs:api -w server`. 190 routes. Do not edit by hand.

## Conventions

- **Address:** every path below starts with `/api`. `GET /api/health` answers 200 while the database is connected, and 503 otherwise.
- **Sign-in:** send `Authorization: Bearer <access token>`. The token lasts 15 minutes. `POST /auth/refresh` renews it from an httpOnly cookie.
- **Organization:** taken from the signed token and checked against a live membership. There is no way to pass an organization ID.
- **Permission:** where several are listed, any one is enough. Records out of reach answer 404, the same as missing ones.
- **Money:** whole minor units (paise, cents) next to a currency code. Dates are `YYYY-MM-DD`, and moments are ISO 8601.
- **Lists:** take `page` and `limit` (at most 100) and answer `{ page, limit, total, items }`. Lists marked CSV also take `format=csv`, which needs `data.export`.
- **Errors:** `{ "error": { "code", "message", "details" } }`. `details` lists `{ field, message }` for invalid input. A 500 also carries `requestId`, which finds the matching log line.
- **Limits:** 300 requests a minute per person (per address when signed out). Sign-in, registration and email sending have lower limits. A blocked request answers 429.

## auth

| Method | Path | Who | Permission |
|---|---|---|---|
| POST | `/auth/register` | Anyone |  |
| POST | `/auth/verify-email` | Anyone |  |
| POST | `/auth/resend-verification` | Anyone |  |
| POST | `/auth/login` | Anyone |  |
| GET | `/auth/google` | Anyone |  |
| GET | `/auth/google/callback` | Anyone |  |
| POST | `/auth/refresh` | Anyone |  |
| POST | `/auth/forgot-password` | Anyone |  |
| POST | `/auth/reset-password` | Anyone |  |
| POST | `/auth/logout` | Signed in |  |
| POST | `/auth/switch-organization` | Signed in |  |
| PATCH | `/auth/profile` | Signed in |  |
| POST | `/auth/change-password` | Signed in |  |
| POST | `/auth/two-step/setup` | Signed in |  |
| POST | `/auth/two-step/enable` | Signed in |  |
| POST | `/auth/two-step/disable` | Signed in |  |
| GET | `/auth/sessions` | Signed in |  |
| DELETE | `/auth/sessions/:id` | Signed in |  |

## invitations

| Method | Path | Who | Permission |
|---|---|---|---|
| POST | `/invitations/lookup` | Anyone |  |
| POST | `/invitations/accept` | Anyone |  |
| GET | `/invitations` | Active member | `members.invite` |
| POST | `/invitations` | Active member | `members.invite` |
| POST | `/invitations/:id/resend` | Active member | `members.invite` |
| DELETE | `/invitations/:id` | Active member | `members.invite` |

## enquiries

| Method | Path | Who | Permission |
|---|---|---|---|
| POST | `/enquiries` | Anyone |  |

## organizations

| Method | Path | Who | Permission |
|---|---|---|---|
| POST | `/organizations` | Signed in |  |
| GET | `/organizations/current` | Signed in |  |
| PUT | `/organizations/current` | Signed in | `organization.update` |

## platform

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/platform/organizations` | Platform super admin |  |
| PATCH | `/platform/organizations/:id/status` | Platform super admin |  |
| GET | `/platform/enquiries` | Platform super admin |  |
| PATCH | `/platform/enquiries/:id` | Platform super admin |  |
| DELETE | `/platform/enquiries/:id` | Platform super admin |  |

## dashboard

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/dashboard` | Active member |  |
| GET | `/dashboard/today` | Active member |  |

## search

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/search` | Active member |  |

## members

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/members` | Active member | `members.read` |
| PATCH | `/members/:id` | Active member | `members.manage` |
| GET | `/members/:id/work` | Active member | `members.manage` |
| POST | `/members/:id/handover` | Active member | `members.manage` |

## roles

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/roles` | Active member | `roles.read` |
| POST | `/roles` | Active member | `roles.manage` |
| PUT | `/roles/:id` | Active member | `roles.manage` |
| DELETE | `/roles/:id` | Active member | `roles.manage` |

## departments

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/departments` | Active member | `departments.read` |
| POST | `/departments` | Active member | `departments.manage` |
| PUT | `/departments/:id` | Active member | `departments.manage` |
| DELETE | `/departments/:id` | Active member | `departments.manage` |

## notifications

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/notifications` | Active member |  |
| POST | `/notifications/read-all` | Active member |  |
| POST | `/notifications/:id/read` | Active member |  |

## audit-logs

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/audit-logs/filters` | Active member | `audit.read` |
| GET | `/audit-logs` | Active member | `audit.read` |

## crm/owners

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/owners` | Active member | `crm.read` |

## crm/leads

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/leads` | Active member | `crm.read` |
| GET | `/crm/leads/:id` | Active member | `crm.read` |
| POST | `/crm/leads` | Active member | `crm.read` and `crm.write` |
| PUT | `/crm/leads/:id` | Active member | `crm.read` and `crm.write` |
| DELETE | `/crm/leads/:id` | Active member | `crm.read` and `crm.write` |
| POST | `/crm/leads/:id/convert` | Active member | `crm.read` and `crm.write` |
| POST | `/crm/leads/import` | Active member | `crm.read` and `crm.write` |

## crm/customers

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/customers` | Active member | `crm.read` |
| GET | `/crm/customers/:id` | Active member | `crm.read` |
| POST | `/crm/customers` | Active member | `crm.read` and `crm.write` |
| PUT | `/crm/customers/:id` | Active member | `crm.read` and `crm.write` |
| DELETE | `/crm/customers/:id` | Active member | `crm.read` and `crm.write` |
| POST | `/crm/customers/:id/contacts` | Active member | `crm.read` and `crm.write` |

## crm/contacts

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/contacts` | Active member | `crm.read` |
| PUT | `/crm/contacts/:id` | Active member | `crm.read` and `crm.write` |
| DELETE | `/crm/contacts/:id` | Active member | `crm.read` and `crm.write` |

## crm/deals

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/deals` | Active member | `crm.read` |
| GET | `/crm/deals/:id` | Active member | `crm.read` |
| POST | `/crm/deals` | Active member | `crm.read` and `crm.write` |
| PUT | `/crm/deals/:id` | Active member | `crm.read` and `crm.write` |
| PATCH | `/crm/deals/:id/stage` | Active member | `crm.read` and `crm.write` |

## crm/activities

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/activities` | Active member | `crm.read` |
| POST | `/crm/activities` | Active member | `crm.read` and `crm.write` |
| PUT | `/crm/activities/:id` | Active member | `crm.read` and `crm.write` |
| PATCH | `/crm/activities/:id/completion` | Active member | `crm.read` and `crm.write` |
| DELETE | `/crm/activities/:id` | Active member | `crm.read` and `crm.write` |

## crm/quotations

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/quotations` | Active member | `crm.read` |
| GET | `/crm/quotations/:id` | Active member | `crm.read` |
| GET | `/crm/quotations/:id/pdf` | Active member | `crm.read` |
| POST | `/crm/quotations` | Active member | `crm.read` and `crm.write` |
| PUT | `/crm/quotations/:id` | Active member | `crm.read` and `crm.write` |
| DELETE | `/crm/quotations/:id` | Active member | `crm.read` and `crm.write` |
| POST | `/crm/quotations/:id/send` | Active member | `crm.read` and `crm.write` |
| POST | `/crm/quotations/:id/decision` | Active member | `crm.read` and `crm.write` |
| POST | `/crm/quotations/:id/revise` | Active member | `crm.read` and `crm.write` |

## crm/tickets

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/tickets` | Active member | `crm.read` |
| GET | `/crm/tickets/:id` | Active member | `crm.read` |
| POST | `/crm/tickets` | Active member | `crm.read` and `crm.write` |
| PUT | `/crm/tickets/:id` | Active member | `crm.read` and `crm.write` |
| PATCH | `/crm/tickets/:id/status` | Active member | `crm.read` and `crm.write` |
| POST | `/crm/tickets/:id/replies` | Active member | `crm.read` and `crm.write` |

## crm/reports

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/crm/reports/sales` | Active member | `crm.read` |

## erp/people

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/erp/people` | Active member | `erp.projects` |

## erp/projects

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/erp/projects` | Active member | `erp.projects` or `erp.billing` |
| GET | `/erp/projects/ready-deals` | Active member | `erp.projects` |
| POST | `/erp/projects` | Active member | `erp.projects` |
| GET | `/erp/projects/:id` | Active member | `erp.projects` or `erp.billing` |
| GET | `/erp/projects/:id/billing` | Active member | `erp.billing` |
| PUT | `/erp/projects/:id` | Active member | `erp.projects` |
| PATCH | `/erp/projects/:id/status` | Active member | `erp.projects` |
| DELETE | `/erp/projects/:id` | Active member | `erp.projects` |
| POST | `/erp/projects/:id/milestones` | Active member | `erp.projects` |

## erp/milestones

| Method | Path | Who | Permission |
|---|---|---|---|
| PUT | `/erp/milestones/:id` | Active member | `erp.projects` |
| DELETE | `/erp/milestones/:id` | Active member | `erp.projects` |
| PATCH | `/erp/milestones/:id/status` | Active member | `erp.projects` or `erp.billing` |

## erp/tasks

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/erp/tasks` | Active member | `erp.tasks` or `erp.projects` |
| POST | `/erp/tasks` | Active member | `erp.projects` |
| PUT | `/erp/tasks/:id` | Active member | `erp.projects` |
| PATCH | `/erp/tasks/:id/status` | Active member | `erp.tasks` or `erp.projects` |
| DELETE | `/erp/tasks/:id` | Active member | `erp.projects` |

## erp/invoices

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/erp/invoices` | Active member | `erp.billing` or `erp.projects` |
| GET | `/erp/invoices/:id` | Active member | `erp.billing` or `erp.projects` |
| GET | `/erp/invoices/:id/pdf` | Active member | `erp.billing` or `erp.projects` |
| POST | `/erp/invoices` | Active member | `erp.billing` |
| PUT | `/erp/invoices/:id` | Active member | `erp.billing` |
| DELETE | `/erp/invoices/:id` | Active member | `erp.billing` |
| POST | `/erp/invoices/:id/issue` | Active member | `erp.billing` |
| POST | `/erp/invoices/:id/void` | Active member | `erp.billing` |
| POST | `/erp/invoices/:id/payments` | Active member | `erp.billing` |
| POST | `/erp/invoices/:id/payments/:paymentId/reverse` | Active member | `erp.billing` |

## erp/payments

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/erp/payments` | Active member | `erp.billing` |

## erp/expenses

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/erp/expenses` | Active member | `erp.expenses` or `erp.expenses.approve` |
| POST | `/erp/expenses` | Active member | `erp.expenses` |
| PUT | `/erp/expenses/:id` | Active member | `erp.expenses` |
| DELETE | `/erp/expenses/:id` | Active member | `erp.expenses` |
| PATCH | `/erp/expenses/:id/decision` | Active member | `erp.expenses.approve` |

## erp/reports

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/erp/reports/financial` | Active member | `erp.reports` |

## hr/me

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/me` | Active member | `hr.self` or `hr.manage` |

## hr/availability

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/availability` | Active member | `hr.self` or `hr.manage` |

## hr/employees

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/employees` | Active member | `hr.manage` |
| POST | `/hr/employees` | Active member | `hr.manage` |
| GET | `/hr/employees/:id` | Active member | `hr.manage` |
| PUT | `/hr/employees/:id` | Active member | `hr.manage` |
| PATCH | `/hr/employees/:id/status` | Active member | `hr.manage` |
| DELETE | `/hr/employees/:id` | Active member | `hr.manage` |

## hr/attendance

| Method | Path | Who | Permission |
|---|---|---|---|
| POST | `/hr/attendance/check-in` | Active member | `hr.self` |
| POST | `/hr/attendance/check-out` | Active member | `hr.self` |
| GET | `/hr/attendance/month` | Active member | `hr.self` or `hr.manage` |
| GET | `/hr/attendance/day` | Active member | `hr.self` or `hr.manage` |

## hr/leaves

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/leaves` | Active member | `hr.self` or `hr.manage` |
| POST | `/hr/leaves` | Active member | `hr.self` |
| POST | `/hr/leaves/:id/cancel` | Active member | `hr.self` |
| PATCH | `/hr/leaves/:id/decision` | Active member | `hr.self` or `hr.manage` |

## hr/corrections

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/corrections` | Active member | `hr.self` or `hr.manage` |
| POST | `/hr/corrections` | Active member | `hr.self` |
| POST | `/hr/corrections/:id/cancel` | Active member | `hr.self` |
| PATCH | `/hr/corrections/:id/decision` | Active member | `hr.self` or `hr.manage` |

## hr/balances

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/balances` | Active member | `hr.self` or `hr.manage` |
| PUT | `/hr/balances/:id` | Active member | `hr.manage` |

## hr/holidays

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/holidays` | Active member | `hr.self` or `hr.manage` |
| POST | `/hr/holidays` | Active member | `hr.manage` |
| DELETE | `/hr/holidays/:id` | Active member | `hr.manage` |

## hr/leave-policy

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/leave-policy` | Active member | `hr.manage` |
| PUT | `/hr/leave-policy` | Active member | `hr.manage` |

## hr/salaries

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/salaries/:id` | Active member | `hr.salary` |
| PUT | `/hr/salaries/:id` | Active member | `hr.salary` |

## hr/payroll

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/payroll` | Active member | `hr.salary` or `hr.payroll.approve` |
| POST | `/hr/payroll` | Active member | `hr.salary` |
| GET | `/hr/payroll/:id` | Active member | `hr.salary` or `hr.payroll.approve` |
| POST | `/hr/payroll/:id/recalculate` | Active member | `hr.salary` |
| PUT | `/hr/payroll/:id/payslips/:slipId` | Active member | `hr.salary` |
| PATCH | `/hr/payroll/:id/status` | Active member | `hr.salary` or `hr.payroll.approve` |
| DELETE | `/hr/payroll/:id` | Active member | `hr.salary` |

## hr/payslips

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/payslips` | Active member | `hr.self` |
| GET | `/hr/payslips/:id/pdf` | Active member | `hr.self` or `hr.salary` or `hr.payroll.approve` |

## hr/jobs

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/jobs` | Active member | `hr.recruit` |
| GET | `/hr/jobs/:id` | Active member | `hr.recruit` |
| POST | `/hr/jobs` | Active member | `hr.recruit` |
| PUT | `/hr/jobs/:id` | Active member | `hr.recruit` |
| DELETE | `/hr/jobs/:id` | Active member | `hr.recruit` |

## hr/candidates

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/candidates` | Active member | `hr.recruit` |
| GET | `/hr/candidates/:id` | Active member | `hr.recruit` |
| POST | `/hr/candidates` | Active member | `hr.recruit` |
| PUT | `/hr/candidates/:id` | Active member | `hr.recruit` |
| PATCH | `/hr/candidates/:id/stage` | Active member | `hr.recruit` |
| DELETE | `/hr/candidates/:id` | Active member | `hr.recruit` |
| POST | `/hr/candidates/:id/interviews` | Active member | `hr.recruit` |
| POST | `/hr/candidates/:id/hire` | Active member | `hr.recruit` and `hr.manage` |

## hr/interviews

| Method | Path | Who | Permission |
|---|---|---|---|
| GET | `/hr/interviews` | Active member | `hr.self` or `hr.recruit` |
| PATCH | `/hr/interviews/:id` | Active member | `hr.self` or `hr.recruit` |

## hr/offers

| Method | Path | Who | Permission |
|---|---|---|---|
| POST | `/hr/offers` | Active member | `hr.recruit` |
| PUT | `/hr/offers/:id` | Active member | `hr.recruit` |
| DELETE | `/hr/offers/:id` | Active member | `hr.recruit` |
| GET | `/hr/offers/:id/pdf` | Active member | `hr.recruit` |
| POST | `/hr/offers/:id/send` | Active member | `hr.recruit` |
| POST | `/hr/offers/:id/decision` | Active member | `hr.recruit` |
