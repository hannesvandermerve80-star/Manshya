#!/usr/bin/env node
/**
 * Recovery drill: back up a database, restore the backup to a fresh file as a recovery would, and prove the restored
 * copy is the same bank. See docs/backup-recovery.md. Never touches the source except to read it.
 *
 *   node scripts/dr-drill.mjs --db <database file> [--work <folder>] [--json] [--keep-files]
 *
 * Uses BACKUP_ENCRYPTION_KEY when set (so the drill also proves the production key works); otherwise a one-off key, so
 * the encryption path is always exercised. Checks, on the restored copy: the manifest's SHA-256, decryption with the
 * authentication tag, SQLite's integrity check and foreign keys, the independent books audit, and that every table's row
 * count, the ledger's debits and credits per currency and customer balances per currency equal the snapshot's.
 * Reports how long the backup and the restore took (the restore time is the measured part of the recovery time).
 * Exit 0: drill passed. 1: it failed (the report says where).
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backupKey, databaseFile, inspect, makeBackup, restoreBackup } from './backup-core.mjs'

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const steps = []
const step = (name, ok, detail) => { steps.push({ name, ok, ...(detail !== undefined ? { detail } : {}) }); return ok }
let work
try {
  const db = databaseFile(opt('--db'))
  work = mkdtempSync(join(opt('--work') ?? tmpdir(), 'manshya-drill-'))
  const prodKey = backupKey()
  const key = prodKey ?? randomBytes(32)
  const t0 = Date.now()
  const { artifact, manifest } = makeBackup({ db, dir: join(work, 'backups'), key, keep: 1 })
  const backupMs = Date.now() - t0
  step('Backup taken, integrity checked and encrypted', manifest.content.ok && manifest.encrypted, { artifact: manifest.artifact, bytes: manifest.bytes, ms: backupMs, key: prodKey ? 'BACKUP_ENCRYPTION_KEY' : 'one-off drill key' })
  step('Books audit on the snapshot', manifest.books.ok, manifest.books.ok ? undefined : manifest.books.failed)
  const target = join(work, 'restored', 'manshya.db')
  const r = restoreBackup({ artifact, target, key, acceptBooksFailure: true })
  step('Restored: SHA-256 matches the manifest, decrypted, integrity and foreign keys OK', r.content.ok, { ms: r.durationMs })
  step('Books audit on the restored copy', r.books.ok, r.books.ok ? undefined : r.books.failed)
  const restored = inspect(target), snap = manifest.content
  const rowDiff = Object.keys({ ...snap.rows, ...restored.rows }).filter(t => snap.rows[t] !== restored.rows[t]).map(t => `${t}: ${snap.rows[t]} → ${restored.rows[t]}`)
  step('Every table has the same number of rows as the snapshot', rowDiff.length === 0, rowDiff.length ? rowDiff.slice(0, 20) : { tables: Object.keys(snap.rows).length })
  step('Ledger debits and credits per currency equal the snapshot', JSON.stringify(snap.ledgerTotals) === JSON.stringify(restored.ledgerTotals), restored.ledgerTotals)
  step('Customer balances per currency equal the snapshot', JSON.stringify(snap.customerBalances) === JSON.stringify(restored.customerBalances), restored.customerBalances)
  step('Latest migration is the same', snap.latestMigration === restored.latestMigration, restored.latestMigration)
  const report = { ok: steps.every(s => s.ok), source: db, at: new Date().toISOString(), backupMs, restoreMs: r.durationMs, steps }
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2))
  else {
    for (const s of steps) console.log(`${s.ok ? 'PASS' : 'FAIL'}  ${s.name}${s.ok ? '' : `: ${JSON.stringify(s.detail)}`}`)
    console.log(`Backup ${backupMs} ms, restore ${r.durationMs} ms.`)
    console.log(report.ok ? 'DRILL OK' : 'DRILL FAILED')
  }
  process.exitCode = report.ok ? 0 : 1
} catch (e) {
  step('Drill ran to the end', false, e instanceof Error ? e.message : String(e))
  if (args.includes('--json')) console.log(JSON.stringify({ ok: false, steps }, null, 2))
  else console.error(`DRILL FAILED: ${e instanceof Error ? e.message : e}`)
  process.exitCode = 1
} finally {
  if (work && !args.includes('--keep-files')) rmSync(work, { recursive: true, force: true })
}
