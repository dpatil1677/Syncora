# Changelog

## Interviews in the Today list, December 2026

- The dashboard's Today list shows the interviews the signed-in person holds today, and earlier ones still without a result. Results can be recorded there. The part is hidden when there are none
- `GET /dashboard/today` also answers `interviews`, or `null` when there are none

## Next steps on deals, December 2026

- Cards on the deal board show the next planned activity, or that nothing is planned. Late steps and passed closing dates are red
- The deal page has a stage bar in place of the stage list, a "Mark as lost" button, and the next step with "Mark as done" or "Plan next step"
- Deals in API answers also carry `nextStep` (the earliest unfinished activity of the deal or the lead it came from, or `null`) and `closeOverdue`. Closed deals have neither. Nothing was removed or renamed

## Today list on the dashboard, December 2026

- The dashboard opens with what is waiting for the signed-in person: their tasks and follow-ups due by today, and requests they can decide (leave, attendance corrections, expenses, payroll)
- Tasks and follow-ups can be ticked off there, and unticked again until the page is reloaded. Approvals open the page where they are decided
- `GET /dashboard/today` returns the list, at most 6 of each kind with the full count. A part a role never uses is `null`
- "Expenses to approve", "Leave to decide" and "Corrections to decide" on the dashboard now count only what the person can decide. Their own requests count only when nobody else can decide them

## Public website, December 2026

- 29 public pages: home, features, benefits, pricing, business types, guides, questions, about, contact, demo, trial and sitemap. The words are in `client/src/site/content.js`
- `POST /enquiries` for demo requests and messages, limited to 10 an hour per address. Platform administrators read, update and delete them under **Platform > Requests from the site**
- `SALES_EMAIL` (optional) also emails each request
- Plans show "Ask for a price" until `price` is set in `content.js`. There is no billing, and plans do not limit anything
- The product name is in `client/src/brand.js` and `server/src/config/brand.js`
- `npm run site:pictures` retakes the pictures of the app with sample data
- In local development without a mail server, the page shows the link that would have been emailed. Staging and production never do
- The public site opens even when the API cannot be reached

## Staging setup, December 2026

- `render.staging.yaml` and `STAGING.md` for a separate rehearsal copy
- `APP_STAGE=staging`: badge, `[Staging]` in email subjects, hidden from search engines
- Staging and production refuse each other's database names
- `npm run smoke` checks a live site, and `npm run backup -- --rehearse` proves a restore works

## Enterprise audit, December 2026

### Changed in a way that affects API clients

- `POST /auth/verify-email` now needs `password` as well as `token`, and answers with a session. The web app is updated. Links sent earlier still work.
- `POST /auth/login` answers `{ "secondStep": true }` instead of a session when the account has two-step verification and no `code` was sent.
- Requests during a database outage answer 503 `UNAVAILABLE` instead of 500.

Nothing else was removed or renamed.

### Added

- Two-step verification with recovery codes, and an organization setting that requires it
- Lead import from CSV
- Work handover when someone leaves or changes role
- Search across everything (⌘K or Ctrl+K)
- CSV export of 10 lists, and the `data.export` permission. Sales executives and employees do not have it
- Audit log filters
- Warnings when two people edit the same record: optional `If-Match` header, `version` on records
- An error page that keeps the rest of the app working, and proper "page not found" pages
- JSON logs with request IDs
- `npm run backup`, `restore`, `ops-check`, `reset-two-step`, `docs:api`, `lint` and `test:e2e`
- Browser tests, lint rules and a GitHub Actions workflow

### Fixed

BUG-001 to BUG-007. See [BUG_TRACKER.md](BUG_TRACKER.md).

### Improved

- The main script is 20% smaller, because pages load when opened.
