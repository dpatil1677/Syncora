# Known limitations

## Left out by decision

- **Assets, vendors and supplier bills.** You chose to leave these out. ERPNext and NetSuite have them.

## Missing features

| Area | Limitation |
|---|---|
| Records | No archive and restore. Members can be deactivated and reactivated |
| Duplicates | Checked when importing leads only. There is no merge |
| Files | No uploads. Resumes and logos are links |
| Invoices | Each one needs a project |
| Time | No timesheets, so work cannot be billed by the hour |
| Payroll | No tax or statutory contributions |
| HR | No performance reviews, shifts or automatic leave carry-over |
| Sales | No forecasting, lead scoring or email integration |
| Automation | Fixed reminders and notifications only. No workflow builder |
| Exports | CSV and PDF. No Excel files, though Excel opens the CSV |
| Accounts | No change of email address, account deletion or organization deletion |
| Platform admin | Lists, suspends and reactivates organizations. No billing, usage limits or support impersonation |
| Public site | No privacy policy or terms pages yet: these need your company's details and legal advice. Demo requests are confirmed by hand, not booked in a calendar. Requests stay until someone deletes them |
| AI | None. No use was found that justified the cost and privacy risk yet |

## Behaviour to know about

- Accepting a quotation sets the deal value to its total **including tax**. Sales reports use that figure.
- The Facebook button on the sign-in page only says that it is not available yet. Google works once its keys are set.
- Google sign-in is refused for accounts with two-step verification.
- Changing `JWT_SECRET` stops authenticator codes from working. Recovery codes still work.
- Request limits are kept in memory, so run one API instance only.
- Exports stop at 50,000 rows and imports at 1,000.
- Notifications and audit entries are never removed.
