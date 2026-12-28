# Feature gap analysis

Sources are in [COMPETITOR_ANALYSIS.md](COMPETITOR_ANALYSIS.md). Value, effort and priority are judgements.

## Closed in this audit

| Competitor feature | Purpose | Was in Syncora | Now | Value | Effort | Priority |
|---|---|---|---|---|---|---|
| Two-factor sign-in, can be required (HubSpot, Zoho, Odoo) | Protect accounts | No | Authenticator app, recovery codes, organization setting | High | Medium | Critical |
| Import from a file (Salesforce, HubSpot, Pipedrive) | Move in from another tool | No | Leads, up to 1,000 rows, with a check first and duplicates skipped. Other records missing | High | Medium | High |
| Moving work when someone leaves (Salesforce, Pipedrive) | No lost customers | No | All unfinished work moves in one step | High | Medium | High |
| Export (monday and others) | Own your data | No | 10 lists as CSV, with a permission and an audit entry | High | Low | High |
| Search everything | Find things quickly | No | ⌘K or Ctrl+K, limited to what you may open | Medium | Medium | High |
| Warning on conflicting edits | No lost changes | No | On all edit forms for main records | High | Medium | High |
| Audit log filters | Investigations | List only | Area, person, dates, CSV | Medium | Low | Medium |

## Still open

| Competitor feature | Purpose | In Syncora | Missing | Value | Effort | Priority |
|---|---|---|---|---|---|---|
| Account and organization deletion | Privacy requests | No | Deletion with a waiting period, data copy | High | Medium | High |
| Merging duplicates (Salesforce, Dynamics, Odoo) | Clean data | Import check only | Warning when adding, merge | High | Medium | High |
| Timesheets and hourly billing (ERPNext, NetSuite, SAP) | Bill service work | No | Time entries, approval, invoice lines | High | High | High |
| File storage (BambooHR) | Contracts, receipts, resumes | Links only | Storage service, virus scan, access rules. **Costs money** | High | Medium | High |
| Archive and restore | Tidy lists without losing history | Members only | Archive on main records | Medium | Medium | Medium |
| Workflow rules (Zoho, Freshsales) | Less manual work | Fixed reminders | Triggers, conditions, actions | High | High | Medium |
| Supplier bills, assets (ERPNext) | Full cost control | No, by your decision | Everything | Medium | High | Your decision |
| Forecasting (Dynamics) | Plan revenue | Weighted pipeline | By month and person, targets | Medium | Medium | Medium |
| Performance reviews (Zoho People, BambooHR) | Develop staff | No | Cycles, goals, feedback | Medium | High | Medium |
| Leave that builds up, shifts (Zoho People) | Complex policies | Yearly allowance | Monthly build-up, rosters | Medium | Medium | Low |
| Electronic signatures (BambooHR) | Faster offers | HR records the answer | Signing service. **Costs money** | Medium | Medium | Low |
| Lead scoring (Freshsales) | Focus on good leads | No | Rules or a model | Low | Medium | Low |
