# Test report

Last run on 29 December 2026, macOS, Node 26, after the staging setup. **All passed.**

| Suite | Command | Passed | Failed |
|---|---|--:|--:|
| API and unit tests (22 files) | `npm test` | 257 | 0 |
| Browser tests in Chrome, desktop and phone size | `npm run test:e2e` | 26 | 0 |
| Lint | `npm run lint` | No errors | 0 |
| Production build | `npm run build` | Builds | 0 |
| Clean install from Git into an empty folder | `npm ci`, build, lint, 8 tests | 8 | 0 |

The audit started from 187 passing tests.

**API code coverage:** 95.2% of lines, 93.9% of statements, 96.4% of functions, 84.7% of branches. This now counts every server file. The 97.1% at the start left out files that no test loaded, so the two cannot be compared. The web app is covered by the browser tests and has no coverage figure.

## Business simulation

`simulation.test.js` runs three made-up companies at the same time: a studio in India (INR), a software company in New York (USD) and a consultancy in Kuwait (KWD, three decimals, Sunday to Thursday week).

| Step | Result |
|---|---|
| 1–5 Register, profile, departments and roles, invitations, onboarding | Passed |
| 6–8 Leads, conversion, winning deals, new customers | Passed |
| 9–10 Quotations, invoices, part payments, expenses | Passed. A payment sent twice was counted once |
| 11–12 Attendance, leave, payroll | Passed. The preparer could not approve it |
| 13 Employee documents | Passed for salary slips. **File upload does not exist** |
| 14 Reports and exports | Passed. Totals matched to the smallest unit |
| 15–16 Change settings, roles and permissions | Passed. Effective at once |
| 17 Archive and restore | Passed for members. **Business records cannot be archived** |
| 18 Reaching another organization | Refused for records, PDFs, payslips, payments and exports |
| 19–20 Failure and recovery | Passed. Nothing half-saved, and the retry worked |

The simulation found no new defect. The load and outage check found BUG-007.

## Browser tests

Sign-up and sign-out, lead to deal, a deal's next step and stage bar, search by keyboard, import and export, two-step verification, an invited employee's restricted view, two people editing one record, a lost connection, and opening every menu page on desktop and phone sizes. Any script error fails the test.

## Not tested

- Firefox, Safari and real phones.
- Screen readers. Labels, keyboard use and contrast were built to WCAG 2.2 AA rules, but no formal accessibility audit was done.
- Real email delivery, Google sign-in with real keys, and hosting.
- The CI workflow on GitHub, because the project has not been pushed. The same commands passed locally.
