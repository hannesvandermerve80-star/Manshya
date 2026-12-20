#!/usr/bin/env node
/**
 * Takes an encrypted, checked backup of the bank's SQLite database. See docs/backup-recovery.md.
 *
 *   BACKUP_ENCRYPTION_KEY=<64 hex> node scripts/backup.mjs [--db <file>] [--dir <folder>] [--keep 14] [--json]
 *
 * --db defaults to DATABASE_URL; --dir to BACKUP_DIR; --keep to BACKUP_KEEP (14). Without BACKUP_ENCRYPTION_KEY it
 * refuses, unless --plaintext is given outside production (local drills only).
 * Exit: 0 backup kept and books OK; 3 backup kept but the books audit failed (raise an incident); 1 no backup.
 */
import { backupKey, databaseFile, makeBackup } from './backup-core.mjs'

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
try {
  const db = databaseFile(opt('--db'))
  const dir = opt('--dir') ?? process.env.BACKUP_DIR
  if (!dir) throw new Error('Give --dir, or set BACKUP_DIR.')
  let key = backupKey()
  if (!key) {
    if (!args.includes('--plaintext')) throw new Error('Set BACKUP_ENCRYPTION_KEY (openssl rand -hex 32). Backups of customer data are always encrypted.')
    if (process.env.NODE_ENV === 'production') throw new Error('--plaintext is refused in production.')
    key = null
  }
  const keep = Number(opt('--keep') ?? process.env.BACKUP_KEEP ?? 14)
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw new Error('--keep must be 1 to 365.')
  const { manifest, removed } = makeBackup({ db, dir, key, keep })
  if (args.includes('--json')) console.log(JSON.stringify(manifest, null, 2))
  else {
    console.log(`Backup ${manifest.artifact}: ${(manifest.bytes / 1048576).toFixed(1)} MB, ${manifest.encrypted ? 'encrypted' : 'NOT encrypted'}, SHA-256 ${manifest.sha256.slice(0, 16)}…, ${manifest.durationMs} ms`)
    console.log(`Integrity: ${manifest.content.integrity}. Books audit: ${manifest.books.ok ? 'OK' : `FAILED (${manifest.books.failed.join('; ') || manifest.books.error})`}.`)
    if (removed.length) console.log(`Removed ${removed.length} older backup(s).`)
  }
  process.exit(manifest.books.ok ? 0 : 3)
} catch (e) {
  console.error(`Backup failed: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
}
