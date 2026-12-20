# Backup, recovery and disaster recovery (Phase 10, part 2)

Manshya keeps all its data in one SQLite file on the service's persistent volume (`DATABASE_URL=file:...`). This page
covers how that file is backed up, how it is restored, how a recovery is rehearsed, and what still depends on
infrastructure outside the code.

## What is built
| Piece | File | What it does |
|---|---|---|
| Backup | `scripts/backup.mjs` | Consistent snapshot (`VACUUM INTO`, one read transaction, safe while the bank posts), SQLite integrity and foreign-key check, the independent books audit (`scripts/verify-books.mjs`), AES-256-GCM encryption, SHA-256 manifest, retention. |
| Automatic backups | `src/instrumentation.ts` | When `BACKUP_DIR` is set, the running bank takes a backup every `BACKUP_INTERVAL_HOURS` in a separate process, whether or not money services are on. Failures are logged as errors every 15 minutes until fixed. |
| Restore | `scripts/restore.mjs` | Checks the manifest's SHA-256, decrypts (the authentication tag detects any change), checks integrity and audits the books on the restored copy, then replaces the target, keeping the old file beside it. |
| Recovery drill | `scripts/dr-drill.mjs` | Backup, then restore to a fresh file, then proves it is the same bank: every table's row count, ledger debits and credits per currency, customer balances per currency, latest migration, books audit. Reports how long the backup and the restore took. |

All four use Node's built-in modules only (`node:sqlite`, `node:crypto`). They need Node 22.5 or later; production
runs Node 24 (`package.json` engines). They are tested by `tests/backup.test.mjs`, and the security suite runs a full
recovery drill on the books-scenario database on every pull request.

## Settings
| Variable | Meaning |
|---|---|
| `BACKUP_DIR` | Folder for backups, for example `/data/backups` on the volume. Unset: no automatic backups. |
| `BACKUP_ENCRYPTION_KEY` | 64 hex characters (`openssl rand -hex 32`). Required: backups of customer data are always encrypted (`--plaintext` is refused in production). |
| `BACKUP_INTERVAL_HOURS` | Hours between automatic backups, 1 to 168. Default 6. This is the **recovery point**: at most this much data can be lost if the volume is lost. Use 1 once off-site copies are in place. |
| `BACKUP_KEEP` | How many backups to keep in `BACKUP_DIR`. Default 14. |

**The key.** Keep `BACKUP_ENCRYPTION_KEY` in the service's secret variables **and** in a second place that does not
depend on the hosting provider: the bank's password manager or a sealed offline copy, held by two named people. A backup
cannot be read without its key; losing the key makes every backup useless. Each manifest records a fingerprint of the
key (not the key), so the right key can be identified. To rotate: set a new key (new backups use it), and keep the old
key until every backup made with it has been pruned.

## Taking a backup by hand
```
BACKUP_ENCRYPTION_KEY=… node scripts/backup.mjs --dir /data/backups
```
- **Exit 0:** the backup was kept and the books audit passed.
- **Exit 3:** the backup was kept, but the books audit failed. Treat that as an incident and open
  `/staff/reports/ledger`.
- **Exit 1:** no backup was made.

The output, the `.json` manifest and `latest.json` in the folder record what was kept.

## Restoring (runbook)
Use this after data loss or corruption. Follow the order of the release sequence in `CLAUDE.md`.
1. **Stop new money movements.** Set `PAYOUTS_PAUSED=true`, put ATMs in maintenance, and tell staff to stop releasing
   payouts.
2. **Stop the service**, so nothing writes to the database.
3. **Choose the backup.** For corruption, choose the last backup taken before it began; each manifest says when.
4. **Restore it:**
   ```
   BACKUP_ENCRYPTION_KEY=… node scripts/restore.mjs /data/backups/manshya-<time>.db.enc --to /data/manshya.db --force
   ```
   The current file (with its `-wal` and `-shm` files) is kept as `manshya.db.before-restore-<time>`. A restored copy
   that fails its integrity check or the books audit replaces nothing.
5. **Start with money services off:** remove `BANKING_LIVE`. Open `/staff/reports/ledger` and confirm every check
   passes. Run `node scripts/verify-books.mjs /data/manshya.db` as well.
6. **Rebuild the gap between the backup and the failure.** Card network, payment gateway and ATM messages are
   idempotent on their references, so providers can resend them. Then:
   - reconcile the settlement bank, mobile money and card scheme statements for the period
     (`/staff/reports/settlement`);
   - check ATM cash counts.
7. **Switch money services back on**, then remove `PAYOUTS_PAUSED`. Record the incident in the security incident
   register.

## Recovery drill
Run it monthly, and after any change to the database or the backup tooling. It reads the live file and changes
nothing:
```
BACKUP_ENCRYPTION_KEY=… node scripts/dr-drill.mjs --db /data/manshya.db
```
It prints PASS or FAIL for each step, the backup and restore times, and `DRILL OK`. Record the date, the result and
the times. On a copy of the books-scenario database it took 0.2 seconds to back up and 0.1 seconds to restore an 8 MB
database. The **recovery time** in production is mostly the time to stop, restore and start the service, so measure it
on the first production drill.

## What still depends on infrastructure (pending)
These cannot be done in code, and are **not done yet**:
- **A copy in a second region.** Backups currently sit on the same volume as the database, so they protect against
  corruption and mistakes, not against losing the volume or the region. To fix this:
  - create an object-storage bucket in a different region from production (for example the provider's second South
    African region, within the data-residency rules for South African and Zambian customers' data);
  - copy each `.enc` file and its `.json` manifest there after every backup.
  
  The files are encrypted, so the storage provider cannot read them. Until this exists, the brief's "geographically
  separated disaster recovery" is **not met**.
- **Provider volume backups.** Turn on the hosting provider's scheduled backups of the volume, as a second, independent
  layer. The Railway project that runs Manshya is not visible from the account connected here, so this could not be
  checked or switched on.
- **Standby capacity.** A second region needs a standby service (or a documented way to start one there) and DNS that
  can be switched. The restore runbook above works the same on a new service.
- **Recovery targets.** The board sets the recovery point and recovery time objectives. The defaults here are a 6-hour
  recovery point and a recovery time that is measured on the first production drill.
