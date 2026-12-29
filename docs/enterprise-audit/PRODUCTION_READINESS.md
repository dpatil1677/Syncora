# Production readiness

**Verdict: ready for staging, not yet for real customers.** The code has no known critical or high defect. What is missing can only be proven on a hosted system.

| Area | State | Evidence | Open |
|---|---|---|---|
| CRM | Ready for staging | 7 features tested, simulation reconciled | Duplicate merge |
| ERP | Ready for staging | Totals match to the smallest unit in 3 currencies | Timesheets, supplier bills |
| HRMS | Ready for staging | Payroll, leave and hiring tested | **Payroll has no tax or statutory rules** |
| Security | Good, not independently checked | [SECURITY_AUDIT.md](SECURITY_AUDIT.md) | Penetration test |
| Database | Good | [DATABASE_AUDIT.md](DATABASE_AUDIT.md) | Restore from the hosted database |
| UI and UX | Good | Every menu page opened at two sizes | Screen reader test, Safari, Firefox |
| Performance | Good at the tested size | [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) | Measure on the real server |
| Reliability | Good | Outage and failed change tested | Alerting |
| Scalability | Limited | One instance only | Shared store for request limits |
| Deployment | Prepared, not done | Clean install and build pass | Staging, CI on GitHub |
| Maintainability | Good | 243 tests, 95% of server lines, lint, generated API list | No tests for single web components |

## Needed before real customers

- [x] No known critical or high defects
- [x] All tests pass, and a clean install works
- [x] Tenant isolation tested on every route group
- [x] Backup and restore tested locally
- [ ] CI passes on GitHub
- [ ] Staging checked with real email ([checklist](../../STAGING.md), configuration ready)
- [ ] Backup restored from the hosted database
- [ ] Uptime check and error alerts
- [ ] Independent security test, before real payroll data
- [ ] A way to delete accounts and organizations
- [ ] Privacy policy, terms and payroll rules checked by someone qualified
