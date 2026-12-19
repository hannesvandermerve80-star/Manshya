# Performance and load testing (Phase 10, part 3)

## Tools
| Tool | What it measures |
|---|---|
| `scripts/load-test.mjs` | HTTP: many simultaneous clients on one URL for a fixed time. Reports requests per second, latency percentiles and status codes. Node built-ins only. It refuses hosts that look like production. |
| `tests/integration/ledger-load.run.ts` | The ledger itself: many customers posting at once through the real `post()`, under the ledger lock. Reports postings per second and latency, then **proves correctness under load**: money is conserved, every balance equals its transactions, retried requests did not move money twice, the app's reconciliation passes and the independent SQL audit passes. |

The security suite runs a small ledger load (20 customers, 400 operations, 20 at once) on its own database on every
pull request.

```
# HTTP (against a local or staging server you own)
node scripts/load-test.mjs --base http://localhost:3000 --path /api/accounts?depth=0 --header "Authorization: JWT <token>" --concurrency 20 --duration 30
# Ledger
NODE_ENV=production BANKING_LIVE=true DATABASE_URL=file:/tmp/load.db PAYLOAD_SECRET=… pnpm payload migrate
LOAD_CUSTOMERS=200 LOAD_OPERATIONS=6000 LOAD_CONCURRENCY=25 NODE_ENV=production BANKING_LIVE=true DATABASE_URL=file:/tmp/load.db PAYLOAD_SECRET=… pnpm payload run tests/integration/ledger-load.run.ts
```

## Results (19 December 2026)
Environment: the development workspace, **2 CPU cores, 8 GB**, a production build (`next build`, `next start`), SQLite
on local disk. Production hardware will differ, so repeat these numbers on staging before launch. The build here used
webpack, because the workspace cannot reach Google Fonts and Turbopack has no offline font mock. Production builds
with Turbopack.

### Ledger (writes)
| Load | Postings/s | p50 | p95 | p99 | Errors | Books |
|---|---|---|---|---|---|---|
| 1 at a time, 300 operations | 48.5 | 22 ms | 36 ms | 42 ms | 0 | OK |
| 20 at once, 50 customers, 1,000 operations | 44.2 | 424 ms | 817 ms | 913 ms | 0 | OK |
| 25 at once, 200 customers, 6,000 operations | 44.5 | 524 ms | 982 ms | 1,150 ms | 0 | OK |

The mix was 60% own-account transfers (one in six retried with the same key), 20% deposits and 20% withdrawals.
"Insufficient funds" refusals are expected and were not errors.
- **Throughput is flat, about 45 postings a second:** postings are serialised by the ledger lock. Under load, latency
  is mostly waiting for the lock, so it grows with the number of postings waiting.
- **Daily capacity:** 45 a second is about 3.9 million postings a day.
- **Short bursts** (for example payday) queue. 25 waiting postings add about half a second each.

### HTTP (reads)
| Request | 1 client | 10 clients | 50 clients |
|---|---|---|---|
| Home page | 213/s, p95 8 ms | 475/s, p95 34 ms | 550/s, p95 127 ms |
| Customer: own accounts (`/api/accounts`) | 145/s, p95 10 ms | 219/s, p95 58 ms | 232/s, p95 292 ms |
| Customer: last 20 transactions | 147/s, p95 9 ms | 181/s, p95 71 ms | 204/s, p95 299 ms |
| Anonymous `/api/accounts` (refused) | 364/s | 618/s | 658/s |
| App shell (`/dashboard`) | 377/s | 713/s | 1,003/s |
| Status (`/status-api/health`) | 60 per minute per address (rate limit), then 429 | | |

There were no server errors or network errors in any run. Signed-in reads are bound by CPU at about 200 to 230 a
second on 2 cores.

## Finding: memory grew without limit during batches of postings (fixed)
During the ledger load test, the process grew by about 0.4 MB per posting. It used 2.3 GB for 3,000 postings, and a
10,000-posting run was killed by the operating system for lack of memory.
- **The cause:** the SQLite driver (libsql, used through `@libsql/client` by Payload's SQLite adapter) frees a prepared
  statement's native memory only in a finalizer, and finalizers run between turns of the event loop. A batch of
  postings chains promises without ever yielding, so nothing was freed until the batch ended. Production runs such
  batches: scheduled transfers, monthly savings interest, scripts.
- **Requests were not affected:** in a 90-second HTTP run, about 13,000 signed-in requests at 20 at once, the server
  levelled off at about 680 MB and stayed there.
- **The fix:** each ledger transaction now yields one event-loop turn after it closes (`inSqliteTransaction`,
  `src/lib/db-transactions.ts`). Now 6,000 postings peak at 560 MB, and throughput is unchanged (44.5 a second). Nothing
  about the posting itself changed.
- **Not fixed upstream:** the driver also keeps every statement until it is garbage collected (3 to 16 KB each).
  Upgrading the driver (`libsql` 0.5.29 with `@libsql/client` 0.18) showed the same behaviour, so there is nothing to
  gain from changing dependencies for this.

## Architecture limits (and the migration path)
- **One writer.** The bank runs as a single instance on one SQLite file, with postings serialised by an in-process lock.
  That is what makes the ledger simple and safe, and it caps writes at one machine's speed (about 45 postings a second
  measured here). **Never run two instances against the same database file:** the ledger lock is per process.
- **When to move:** if sustained load approaches about 20 postings a second (half the measured capacity), or the bank
  needs more than one active instance for availability.
- **The safest path is PostgreSQL**, in steps:
  1. Postgres in the same South African region.
  2. Ledger postings on database transactions with row locks on the accounts involved, replacing the process lock.
  3. A migration that copies the data and proves equality with `scripts/verify-books.mjs` (or a Postgres port of it)
     before the switch.
  4. A rehearsed cut-over in the style of the existing release sequence.
  
  This is a separate project with its own review. Nothing in this release depends on it.
- **The per-address rate limiter is in memory and per instance.** It keeps at most 2,000 addresses, and the oldest are
  dropped first, so a caller using many addresses can reset other callers' counters. It also trusts `x-real-ip` as the
  client address. Before launch, confirm that the platform's proxy sets that header itself (so callers cannot choose
  it), and put a WAF or the platform's edge rate limiting in front for volumetric attacks.
