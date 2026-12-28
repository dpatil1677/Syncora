# Database audit

MongoDB with 38 application models. It must be a replica set, because changes use transactions.

## Integrity

| Check | Result |
|---|---|
| Tenant ownership | Every business record has an `organizationId`, and it leads every business index. Queries without an organization context fail |
| Unique numbers | Invoices, quotations, projects, offers, tickets and employee codes are unique per organization. 20 invoices issued at the same moment got 20 consecutive numbers |
| One of each | Unique indexes allow one accepted quotation per deal, one project per deal, one payroll per month, one attendance record per day and one payment per request key |
| Money | Whole minor units only. Tested with 2 and 3 decimal currencies |
| Balances | In three simulated companies, every invoice balance equalled its total minus its payments |
| Half-finished changes | A failure on the last write of a lead conversion left no trace, and the retry worked |
| Concurrent edits | An outdated edit is refused (BUG-006) |

MongoDB does not enforce references between collections. The app checks them when saving, and blocks deletions that would leave gaps.

## Indexes

Each list, report and lookup has a matching index led by `organizationId`. Text search inside names cannot use an index fully, so it slows down as one organization grows. [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) has the figures.

## Backup and restore

```bash
npm run backup -w server -- /safe/place/syncora.backup.gz
```

- All collections are read as of the same moment, and a checksum detects damage or a cut-off file.
- Restoring works only into an empty database, so it cannot overwrite live data.
- `backup.test.js` restores a copy and compares every document with the original. It also checks that damaged and incomplete files are refused.
- **Not tested:** a restore from the managed database you will use in production. Do one before launch.

## Growth

Audit entries and notifications are kept for ever. Decide how long to keep them before the database gets large. No migration tool exists yet, and none was needed: new fields have defaults.
