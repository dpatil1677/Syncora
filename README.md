<img src="client/src/assets/logo.svg" alt="Syncora" width="300">

# Syncora

A multi-tenant workspace for service companies. It currently has:

- **Foundation:** accounts, organizations, tenant isolation, roles, invitations, departments, notifications, two-step verification, search, CSV export, work handover and the audit log.
- **CRM:** leads with CSV import, customers and contacts, a deal pipeline, activities with reminders, quotations with PDFs, support tickets and sales reports.
- **ERP:** projects from won deals, milestones, tasks, invoices with PDFs, part payments, expenses with approval and financial reports.
- **HRMS:** jobs, candidates, interviews, PDF offer letters, employee records and onboarding, attendance with corrections, leave with approval, yearly allowances and holidays, an availability calendar, monthly payroll with approval, PDF salary slips and each employee's own profile.

The optional assets and vendors part of ERP was left out.

## Run it locally

Needs Node.js 22 or newer. MongoDB is downloaded for you on first setup.

```bash
npm install
npm run setup   # creates server/.env and downloads MongoDB
npm run dev     # database, API on :4000, web app on http://localhost:5173
npm run seed    # optional, in a second terminal: two demo companies with sample data
```

The seed command prints the demo accounts and their password. Without `SMTP_URL`, emails (verification, invitations, password resets) are printed in the API output, so copy the links from there.

| Command | Purpose |
|---|---|
| `npm test` | API tests against a temporary MongoDB |
| `npm run site:pictures` | Retakes the pictures of the app on the public site, using a temporary database |
| `npm run test:e2e` | Browser tests against a temporary database. Set `BROWSER_CHANNEL=chrome` to use installed Chrome, or run `npx playwright install chromium` once |
| `npm run lint` | Code checks |
| `npm run build` | Production build of the web app |
| `npm run check -w server` | Check settings, prepare the database and test the mail server (`-- --email you@example.com` sends a message) |
| `npm run super-admin -w server -- you@example.com` | Grant platform access to a verified account (`--revoke` removes it) |
| `npm run reset-two-step -w server -- you@example.com` | Turn off two-step verification for someone who lost their phone and codes |
| `npm run backup -w server -- FILE` | Save and verify a copy of the database. `npm run restore` loads it into an empty one |
| `npm run smoke -w server -- https://ADDRESS` | Check a running site from outside, without changing it (`--stage staging` for staging) |
| `npm run ops-check -w server` | Measure speed and recovery on a temporary database |
| `npm run docs:api -w server` | Regenerate the API and role lists. Run it after changing routes or permissions |

## Audit

The [audit documents](docs/enterprise-audit/PROJECT_AUDIT.md) cover security, tests, performance, gaps and what is left before launch.

## Deploy it

Start with a rehearsal copy: [STAGING.md](STAGING.md). The real site is in [DEPLOYMENT.md](DEPLOYMENT.md).

## Structure

```
server/src/
  core/         tenant scoping, permissions, tokens, email, audit, money, line items, PDFs
  middleware/   authentication, tenant resolution, validation, errors
  models/       Mongoose models
  modules/      one folder per feature
client/src/
  lib/          API client, session store, hooks
  components/   app shell and UI components
  pages/
```

## Interface rules

- **Shared parts:** build pages from `components/ui.jsx` and `components/records.jsx`. Colors, field and dropdown styles, and animations live in `index.css`.
- **Contrast:** text needs at least 4.5 to 1, and field edges 3 to 1. Never show meaning by color alone.
- **Dropdowns:** use a real `<select>` (`Field as="select"` or `FilterSelect`). Browsers that support it show the styled list, and others show their own.
- **Motion:** keep it short and decorative. It switches off for people who ask their device for less motion.
- **Feedback:** `FormModal` moves to the first field with a problem, and confirms a saved change with `toast()`.

## Rules to keep when adding a module

1. **Tenant data:** create models with `tenantModel()`. Every query is then limited to the current organization, and queries outside an organization context throw. `$lookup`, `bulkWrite` and pipeline updates are blocked because they cannot be scoped. Never use `Model.collection`, which bypasses the scoping.
2. **References:** check IDs from the client with `belongsToTenant(Model, id)` before saving them.
3. **Routes:** mount them in `app.js` behind `tenant`, and give every route a `can('module.record.action')` check.
4. **Permissions:** add them to `PERMISSIONS` in `core/permissions.js` and grant them to the built-in roles there. Built-in roles read from code, so existing organizations get them without a migration.
5. **Input:** validate with zod and read only `req.valid`.
6. **Changes:** write the record and its `recordAudit()` entry in one `inTransaction()`. Inside it, await operations one at a time.
7. **Edits:** call `assertCurrent(req, record)` before changing a record people edit in a form, and send `editing(record)` from the web app.
8. **Tests:** add the module's list, detail, edit and delete routes to the cross-company tests in `tenant.test.js`.

## CRM rules

- **Flow:** a lead converts to one deal. Winning the deal links an existing customer or creates one from the lead. Closed deals must be reopened before they change.
- **Access:** `crm.read` and `crm.write` cover a person's own records. `crm.all` extends both to everyone's records and allows reassigning. Records out of reach return 404. Owning a deal also opens its customer, including that customer's full history.
- **Money:** amounts are whole minor units (paise, cents) next to a currency code. Never store or add decimals. `core/line-items.js` decides totals, and `client/src/lib/money.js` only previews them.
- **Quotations:** only drafts can change. Sending freezes the content and both parties' details, and changes need a revision. One quotation per deal can be accepted, which updates the deal value.
- **Tickets:** open to the assignee and to anyone who can open the customer. Resolving needs an explanation. Conversation entries cannot be edited, are not emailed, and need an unresolved ticket.
- **Reports:** leads count by the day they were added and outcomes by the day the deal closed, in the organization's time zone. Currencies are never added together. Reopening a deal removes it from the results. The pipeline figures are always as of now.
- **Reminders:** the API checks once a minute for activities that are due and notifies the assignee once.

## ERP rules

- **Projects:** one per won deal. The deal cannot be reopened while its project exists. Only a planned project without invoices can be deleted. Completing one needs every task done.
- **Access:** `erp.projects` covers the projects a person manages, and `erp.projects.all` extends that to every project. `erp.billing` reads every project, approves milestones and handles invoices and payments. `erp.tasks` covers a person's own tasks, where they can change only the status.
- **Milestones:** the project manager marks one completed, someone with `erp.billing` approves it, and it can then be invoiced once. Voiding that invoice makes it billable again.
- **Invoices:** drafts have no number. Issuing gives the next number and freezes the content and both parties' details. Issued invoices are voided, never edited or deleted. "Overdue" and "partly paid" are worked out from the balance and due date, not stored.
- **Payments:** recorded against an issued invoice, up to its balance. Each has a `requestKey`, so a repeated request is recorded once. Mistakes are reversed, never deleted. Change `balance` only in a transaction that has locked the invoice.
- **Expenses:** belong to a project, or to the business in general. `erp.expenses` submits them, and `erp.expenses.approve` decides. Nobody approves their own unless they are the only approver. Approved ones are locked until the approval is withdrawn with a reason.
- **Financial report:** needs `erp.reports`. Invoices count by issue date, payments by the day received and approved expenses by the day spent. Void invoices, reversed payments and undecided expenses are left out. Margin and contribution are the invoiced amount before tax, minus approved expenses.
- **No billing limit:** invoices may add up to more than the deal value, because extra work is common. The project page shows both figures.

## HR rules

- **Employees:** adding one links an existing member, or creates the record and an invitation together. The two are matched by email address, so accepting the invitation links the account. The employee's department and the member's department are always changed together.
- **Access:** `hr.manage` covers every record. `hr.self` covers a person's own record, and also the attendance and requests (not the personal details) of anyone who reports to them. Audit entries name the fields that changed, never their values.
- **Requests:** leave and attendance corrections share `modules/hr/requests.js`. The reporting manager is notified, or HR when there is none, and either can decide. Nobody decides their own unless no one else can.
- **Attendance:** one record per employee and day, dated by the check-in in the organization's time zone. A shift can run past midnight, up to 16 hours. Times change only through an approved correction.
- **Leave:** counted in the organization's working days when it is requested. A day cannot be both worked and full-day leave. Colleagues see who is away, but not the type or reason.
- **Allowances:** `LeavePolicy` holds the days per calendar year for annual, sick and casual leave. An empty value, or no policy, means no limit, and unpaid leave is never limited. Someone who joins during a year gets a share by month, joining month included, rounded to half days. HR adjusts one person's year on their employee page, for example for leave carried over. Nothing carries over by itself.
- **Limits:** pending and approved leave both count, so requests cannot be stacked past the allowance. Approval checks again against approved leave only. Leave over New Year is split between the two years.
- **Holidays:** a holiday is not a working day for leave, attendance or pay, so it costs nobody leave or salary. Adding or removing one counts the leave around it again and tells those employees. A month whose payroll is approved keeps its holidays.
- **Recruitment:** `hr.recruit` manages jobs, candidates, interviews and offers. A candidate is one person's application for one job. Stages can move freely, except that `hired` only follows from hiring and an open offer blocks any move.
- **Interviews:** the interviewer can be any member. They see only the candidate's name, resume link and job on their profile page, and record the result there. Syncora does not contact the candidate about interviews.
- **Offers:** only for selected candidates, one open at a time. Issuing fixes the letter, so a change means withdrawing it and making a new one. HR records the candidate's answer. Pay never appears in the email text or the audit log.
- **Hiring:** needs an accepted offer. It creates the employee, the invitation and, for someone with `hr.salary`, the salary from the offer, all together or not at all. The job closes when every opening is filled. Deleting an employee record added by mistake returns the candidate to Selected.
- **Resumes:** stored as links, because there is no file storage. Deleting a candidate removes their interviews and offers too.
- **Leaving:** marking someone as left keeps their records and tells administrators. It does not deactivate the account.
- **Salaries:** `hr.salary` sets them, each from a month on, and earlier months keep what they had. A month that was paid cannot change. Amounts never go into the audit log.
- **Payroll:** one per month, from draft to submitted to approved. `hr.salary` prepares it and `hr.payroll.approve` approves it or sends it back. Nobody approves what they submitted unless no one else can. Submitting is refused when salaries, employees, leave or holidays changed since the calculation.
- **Pay:** earnings are multiplied by paid days over the month's working days. Joining or leaving mid-month and approved unpaid leave reduce paid days. Missing attendance is only shown to the reviewer. Deductions are fixed amounts, but nothing is deducted from someone with no paid days. It does not calculate tax or statutory contributions.
- **After approval:** nothing about that payroll changes. Slips keep the names, job titles and amounts they were approved with, and corrections go into a later payroll as adjustments. Unpaid leave decided afterwards notifies whoever prepares payroll.
- **Payroll expense:** approval records gross pay as one general expense, unless the approver opts out. A unique index on `payrollId` keeps it to one, and it cannot be changed from the expenses page.
- **Locking:** every change to attendance, corrections or leave first locks the employee, so checks across them stay true under concurrent requests.

## Sessions

The access token lasts 15 minutes and lives in browser memory. The refresh token is in an httpOnly cookie, changes on every use and is stored hashed. Reusing an old one ends the session. Session, membership and role are checked on every request, so revoking access works immediately.

## Deployment notes

- Set the variables in `server/.env.example`. Production requires `SMTP_URL` and an `https` `APP_URL`.
- Simplest setup: run `npm run build`, then `npm start` with `NODE_ENV=production`. The API also serves the web app, on one origin.
- If the web app is hosted separately, proxy `/api` to the API from the same domain. The client calls `/api` on its own origin.
- Rate limits are kept in memory, so use a shared store before running more than one API instance.
