# Bug tracker

Seven defects were confirmed in the application. All are fixed, and each has a test that failed before the fix or reproduces the condition. Tests are in `server/tests/`.

| ID | Module | Severity | Problem | Status |
|---|---|---|---|---|
| BUG-001 | Sign-up | High | Someone could register another person's email and keep access after that person verified it | Fixed |
| BUG-002 | API limits | High | A whole office behind one address shared one request limit | Fixed |
| BUG-003 | Salaries | High | A person with salary access could raise their own pay | Fixed |
| BUG-006 | All records | Medium | Two people editing one record silently overwrote each other | Fixed |
| BUG-007 | Reliability | Medium | With the database down, requests hung for 30 seconds and then failed as an unknown error | Fixed |
| BUG-004 | API | Low | Malformed addresses and bodies were reported as server errors | Fixed |
| BUG-005 | Reminders | Low | One failing reminder stopped the rest of the batch | Fixed |

## BUG-001: account takeover before sign-up

- **Reproduce:** register with a victim's email and your own password. The victim opens the verification link. Sign in with your password.
- **Cause:** the link alone activated the account, along with whatever password had been set by whoever registered.
- **Files:** `modules/auth/service.js`, `modules/auth/routes.js`, `client/src/pages/auth.jsx`
- **Fix:** verifying now needs the account's password as well, and signs the person in. Someone who did not choose the password uses "Forgot password", which replaces it.
- **Test:** `audit.test.js`, BUG-001. **Verified:** passes, and the browser sign-up test uses the new step.
- **Note:** this changes the API. See [CHANGELOG.md](CHANGELOG.md).

## BUG-002: one limit for a whole office

- **Reproduce:** send more than 300 requests in a minute from several signed-in people behind one public address.
- **Cause:** the limit was counted per address only.
- **Files:** `middleware/index.js`, `app.js`
- **Fix:** signed-in requests count per person, from the verified token. Signed-out requests still count per address, and successful sign-ins no longer use up the sign-in limit.
- **Test:** `audit.test.js`, BUG-002. **Verified:** passes.

## BUG-003: setting your own salary

- **Reproduce:** as an HR manager with an employee record, set your own salary, or add an adjustment to your own payslip.
- **Cause:** approvals checked for self-approval, but salary changes did not.
- **Files:** `modules/hr/salaries.js`, `modules/hr/payroll.js`
- **Fix:** refused with `OWN_SALARY` while anyone else can do it. A sole administrator still can, and it is audited.
- **Test:** `audit.test.js`, BUG-003. **Verified:** passes.

## BUG-004: client mistakes shown as server errors

- **Reproduce:** request `/api/crm/leads/%E0%A4%A`, or send a body with an unsupported character set. Both answered 500.
- **Cause:** errors raised by Express before the route were not recognised.
- **Files:** `middleware/index.js`
- **Fix:** they now answer with the right 4xx status and a plain message.
- **Test:** `audit.test.js`, BUG-004. **Verified:** passes.

## BUG-005: one reminder blocks the rest

- **Reproduce:** make one notification fail while several activities are due.
- **Cause:** the loop had no error handling per item.
- **Files:** `modules/crm/reminders.js`
- **Fix:** each reminder is handled on its own, and failures are logged.
- **Test:** `audit.test.js`, BUG-005. **Verified:** passes.

## BUG-006: lost edits

- **Reproduce:** open one lead in two windows, save a change in the first, then save a different change in the second. The first change disappeared without a warning.
- **Cause:** edits did not say which version they were based on.
- **Files:** `core/records.js`, `models/tenant-model.js`, the edit routes of each module, `client/src/lib/api.js` and the edit forms
- **Fix:** records carry a `version`, and the web app sends it back as `If-Match`. An outdated edit is refused with `CHANGED_MEANWHILE`.
- **Test:** `bulk-work.test.js`, BUG-006, and the browser test with two windows. **Verified:** both pass.

## BUG-007: slow failure when the database is away

- **Reproduce:** stop the database and open any page. Found by `npm run ops-check`, which measured 30,034 ms and status 500.
- **Cause:** every request waited for the driver to give up.
- **Files:** `middleware/index.js`, `app.js`, `core/db.js`
- **Fix:** requests answer 503 `UNAVAILABLE` at once, with `Retry-After`. The API reconnects by itself.
- **Test:** `audit.test.js`, BUG-007. **Verified:** 2 ms with status 503, and working again 7.7 seconds after the database returned, without a restart and without losing a record.
