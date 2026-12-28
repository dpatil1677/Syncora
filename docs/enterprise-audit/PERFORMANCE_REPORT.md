# Performance report

Measured on 29 December 2026 with `npm run ops-check -w server`.

**Environment:** Apple M1 with 8 cores and 8 GB of memory, Node 26.0.0, MongoDB 8.3.16. The load generator, the API and the database shared that one computer, and there was no network between them. The rate limits were off. These figures compare parts of the app with each other. They do not predict a hosted server.

**Data:** 31 organizations. One had 20,000 leads and 4,000 deals, and thirty had 300 leads each.

20 requests at a time, for 2.5 seconds each:

| Request | Per second | Median | 95% within | Failed |
|---|--:|--:|--:|--:|
| Dashboard, salesperson | 536 | 37 ms | 45 ms | 0 |
| Lead list, salesperson | 558 | 33 ms | 57 ms | 0 |
| Lead list, small organization | 653 | 29 ms | 43 ms | 0 |
| Lead list, admin with 20,000 leads | 226 | 86 ms | 133 ms | 0 |
| Lead search, admin with 20,000 leads | 89 | 224 ms | 343 ms | 0 |
| Search everything, admin | 293 | 67 ms | 98 ms | 0 |
| Deal board, admin with 4,000 deals | 77 | 276 ms | 355 ms | 0 |
| Sales report, admin | 194 | 103 ms | 138 ms | 0 |
| Add a lead | 538 | 36 ms | 56 ms | 0 |
| **Mix of all, 50 at a time** | 216 | 229 ms | 335 ms | 0 |

API memory after the run was 376 MB. **A server with 512 MB would have little room under similar load.**

## Web app

| | Before | After |
|---|--:|--:|
| Main script | 593 kB | 475 kB (153 kB compressed) |

Pages load when first opened. The charts are a separate 403 kB file that only reports need.

## What to watch

1. **Text search and the deal board** are the slowest. Both are fine at this size. Past roughly 100,000 leads in one organization, use a proper search index (an estimate, not a measurement).
2. **Customer and project pages** load all related records at once, with no limit.
3. **Not tested:** more than 50 requests at a time, several API instances, long runs of an hour or more, and slow networks.
