# Security audit

An internal review of the code with automated tests. It is not an independent penetration test and not a certification. Severity and fixes for each defect are in [BUG_TRACKER.md](BUG_TRACKER.md).

## Result

Three security defects were confirmed and fixed: BUG-001 (account takeover), BUG-002 (shared request limit) and BUG-003 (own salary). No way for one organization to reach another's data was found. No critical or high issue is known to be open.

## OWASP Top 10 (2021)

| Area | What protects it | Evidence |
|---|---|---|
| Broken access control | Every tenant query is scoped automatically and fails without an organization. Every route has a permission check | `tenant.test.js`, `access.test.js`, `route-sweep.test.js`, and step 18 of `simulation.test.js` |
| Cryptographic failures | Passwords use bcrypt. Session, reset and invitation tokens are stored hashed. Two-step secrets are encrypted with AES-256-GCM. Production needs HTTPS and encrypted email | `auth.test.js`, `two-step.test.js`, `config.test.js` |
| Injection | Input is validated with zod. Search text is escaped. CSV cells cannot run as formulas. React escapes output, and the code has no `dangerouslySetInnerHTML` or `eval` | `export-search.test.js` |
| Insecure design | Separation of duties for pay, leave and expenses. Payments cannot be recorded twice | `payroll.test.js`, `erp-finance.test.js`, `audit.test.js` |
| Security misconfiguration | Helmet headers and a content policy. The app refuses to start in production with unsafe settings | `config.test.js`. The browser tests run under the content policy |
| Vulnerable components | `npm audit --omit=dev` reports 0. Another 18 moderate reports are in the test tools only, which are not deployed | Run on 29 December 2026, and on every CI run |
| Authentication failures | Limits on guessing, rotating refresh tokens with reuse detection, optional two-step verification that an organization can require | `auth.test.js`, `two-step.test.js` |
| Integrity failures | Lockfile installs, and CI has read-only access to the repository | `.github/workflows/ci.yml` |
| Logging and monitoring | Append-only audit log, JSON logs with request IDs, no secrets or query strings in logs | `audit.test.js`. **Alerting is not set up** |
| Server-side request forgery | The server fetches no address supplied by a user | Code review |

## Two-step verification

- Works with any authenticator app. Ten recovery codes are shown once and stored hashed.
- Each code works once, and ten wrong codes stop further guessing for a while.
- Google sign-in is refused for these accounts, because it would skip the second step.
- The app secrets are encrypted with a key derived from `JWT_SECRET`. **Changing `JWT_SECRET` makes authenticator codes stop working.** Recovery codes still work, and support can run `npm run reset-two-step -w server -- email`.

## Secrets

No keys, private keys or `.env` files are in Git, including its history. `server/.env.example` has no real values.

## Remaining risks

| Risk | Severity | What to do |
|---|---|---|
| No independent penetration test | Medium | Commission one before storing real payroll data |
| Two-step verification is optional by default | Medium | Turn on "Require two-step verification" in each organization's settings |
| Request limits are kept in memory | Medium with more than one instance | Add a shared store before scaling out |
| No self-service account or organization deletion | Medium | Needed for privacy requests. For now it is manual work in the database |
| No single sign-on (SAML or OIDC for companies) | Low | Add when a customer needs it |
| Passwords are not checked against known leaks | Low | Consider for ASVS level 2 |

Compliance with GDPR, India's DPDP Act, payroll law or tax law was not assessed.
