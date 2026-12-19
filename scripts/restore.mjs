#!/usr/bin/env node
/**
 * Restores a backup made by scripts/backup.mjs. See docs/backup-recovery.md.
 *
 *   BACKUP_ENCRYPTION_KEY=<64 hex> node scripts/restore.mjs <backup file> --to <database file> [--force] [--accept-books-failure]
 *
 * Checks the manifest's SHA-256, decrypts, runs SQLite's integrity check and the independent books audit on the
 * restored copy, and only then replaces the target. An existing target is kept beside it (needs --force). Stop the
 * bank (or point --to at a new file) first.
 */
import { backupKey, restoreBackup } from './backup-core.mjs'

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const artifact = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--to')
try {
  if (!artifact) throw new Error('Give the backup file.')
  const target = opt('--to')
  if (!target) throw new Error('Give --to <database file>.')
  const r = restoreBackup({ artifact, target, key: backupKey(), force: args.includes('--force'), acceptBooksFailure: args.includes('--accept-books-failure') })
  console.log(`Restored ${artifact} to ${r.target} in ${r.durationMs} ms.${r.keptAs ? ` The previous file is kept as ${r.keptAs}.` : ''}`)
  console.log(`Integrity: ${r.content.integrity}. Latest migration: ${r.content.latestMigration ?? 'none'}. Books audit: ${r.books.ok ? 'OK' : `FAILED (${r.books.failed.join('; ')})`}.`)
  console.log('Next: start the bank with money services off (no BANKING_LIVE), open /staff/reports/ledger and confirm every check passes, then switch money services on.')
} catch (e) {
  console.error(`Restore failed: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
}
