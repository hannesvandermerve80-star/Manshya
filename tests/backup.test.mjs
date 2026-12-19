import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const core = await import('../scripts/backup-core.mjs')
const work = mkdtempSync(join(tmpdir(), 'manshya-backup-test-'))
test.after(() => rmSync(work, { recursive: true, force: true }))

/** A tiny bank: one account with one deposit, journal balanced. */
function bank(file, balance = 5000) {
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE gl_accounts (id INTEGER PRIMARY KEY, code TEXT);
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, account_number TEXT, currency TEXT, type TEXT, balance NUMERIC);
    CREATE TABLE transactions (id INTEGER PRIMARY KEY, account_id INTEGER, direction TEXT, amount NUMERIC, balance_after NUMERIC, status TEXT);
    CREATE TABLE journal_entries (id INTEGER PRIMARY KEY, reference TEXT, currency TEXT);
    CREATE TABLE journal_entries_lines (_order INTEGER, _parent_id INTEGER, id TEXT, code TEXT, debit NUMERIC, credit NUMERIC, customer_account_id INTEGER);
    INSERT INTO gl_accounts (code) VALUES ('1010'), ('2010');
    INSERT INTO accounts VALUES (1, '100000000017', 'ZMW', 'Everyday', ${balance});
    INSERT INTO transactions VALUES (1, 1, 'credit', 5000, 5000, 'posted');
    INSERT INTO journal_entries VALUES (1, 'JE-1', 'ZMW');
    INSERT INTO journal_entries_lines VALUES (1, 1, 'a', '1010', 5000, 0, NULL), (2, 1, 'b', '2010', 0, 5000, 1);`)
  db.close()
}

test('the encryption key must be 64 hex characters', () => {
  assert.equal(core.backupKey({}), null)
  assert.throws(() => core.backupKey({ BACKUP_ENCRYPTION_KEY: 'short' }), /64 hex/)
  assert.equal(core.backupKey({ BACKUP_ENCRYPTION_KEY: 'a'.repeat(64) }).length, 32)
})

test('encryption round-trips; a changed byte or a wrong key is refused and leaves no output', () => {
  const plain = join(work, 'plain.bin'), enc = join(work, 'plain.enc'), back = join(work, 'back.bin'), key = randomBytes(32)
  const data = randomBytes(3 * 1024 * 1024 + 17)
  writeFileSync(plain, data)
  core.encryptFile(plain, enc, key)
  assert.ok(core.isEncrypted(enc))
  core.decryptFile(enc, back, key)
  assert.ok(readFileSync(back).equals(data))
  assert.throws(() => core.decryptFile(enc, join(work, 'wrong.bin'), randomBytes(32)), /wrong key, or the file has been changed/)
  assert.equal(existsSync(join(work, 'wrong.bin')), false)
  const bad = readFileSync(enc); bad[bad.length >> 1] ^= 1; writeFileSync(join(work, 'bad.enc'), bad)
  assert.throws(() => core.decryptFile(join(work, 'bad.enc'), join(work, 'bad.bin'), key), /changed or damaged/)
  assert.equal(existsSync(join(work, 'bad.bin')), false)
})

test('a backup is consistent, checked, encrypted, described by a manifest, and old ones are pruned', () => {
  const db = join(work, 'bank.db'), dir = join(work, 'backups'), key = randomBytes(32)
  bank(db)
  const made = []
  for (let i = 0; i < 4; i++) made.push(core.makeBackup({ db, dir, key, keep: 2, now: new Date(Date.UTC(2026, 11, 19, 10, 0, i)) }))
  const last = made.at(-1)
  assert.equal(last.manifest.encrypted, true)
  assert.equal(last.manifest.sha256, core.sha256File(last.artifact))
  assert.equal(last.manifest.content.integrity, 'ok')
  assert.equal(last.manifest.content.rows.accounts, 1)
  assert.deepEqual(last.manifest.books, { ok: true, failed: [] })
  assert.equal(core.listBackups(dir).length, 2, 'only the newest two are kept')
  assert.deepEqual(readdirSync(dir).filter(f => f.startsWith('.')), [], 'no lock or partial file left behind')
  const latest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'))
  assert.equal(latest.artifact, last.manifest.artifact)
  assert.equal(latest.books, true)
})

test('a backup of books that do not add up is kept but flagged', () => {
  const db = join(work, 'broken.db'), dir = join(work, 'broken-backups')
  bank(db, 4999) // the balance no longer equals its transactions or its ledger lines
  const { manifest } = core.makeBackup({ db, dir, key: randomBytes(32), keep: 3 })
  assert.equal(manifest.books.ok, false)
  assert.ok(manifest.books.failed.some(f => /balance equals its transactions/.test(f)))
})

test('restore checks the manifest, decrypts, and keeps the file it replaces', () => {
  const db = join(work, 'r-bank.db'), dir = join(work, 'r-backups'), key = randomBytes(32)
  bank(db)
  const { artifact } = core.makeBackup({ db, dir, key, keep: 3 })
  const target = join(work, 'restored', 'manshya.db')
  const r = core.restoreBackup({ artifact, target, key })
  assert.equal(r.content.rows.journal_entries_lines, 2)
  assert.throws(() => core.restoreBackup({ artifact, target, key }), /exists\. Stop the bank/)
  const again = core.restoreBackup({ artifact, target, key, force: true, now: new Date(Date.UTC(2026, 11, 20)) })
  assert.ok(again.keptAs && existsSync(again.keptAs), 'the replaced file is kept')
  assert.throws(() => core.restoreBackup({ artifact, target: join(work, 'r2.db'), key: randomBytes(32) }), /not the key this backup was made with/)
  // A changed backup no longer matches its manifest.
  const bytes = readFileSync(artifact); bytes[100] ^= 0xff; writeFileSync(artifact, bytes)
  assert.throws(() => core.restoreBackup({ artifact, target: join(work, 'r3.db'), key }), /does not match its manifest/)
  assert.equal(existsSync(join(work, 'r3.db')), false)
})

test('one backup at a time: a fresh lock stops a second one; a lock over two hours old is taken over', async () => {
  const { utimesSync } = await import('node:fs')
  const db = join(work, 'lock-bank.db'), dir = join(work, 'lock-backups')
  bank(db)
  core.makeBackup({ db, dir, key: randomBytes(32), keep: 3 })
  writeFileSync(join(dir, '.backup.lock'), '999')
  assert.throws(() => core.makeBackup({ db, dir, key: randomBytes(32), keep: 3 }), /Another backup is running/)
  const old = (Date.now() - 3 * 3_600_000) / 1000
  utimesSync(join(dir, '.backup.lock'), old, old)
  assert.ok(core.makeBackup({ db, dir, key: randomBytes(32), keep: 3, now: new Date(Date.now() + 1000) }).manifest.content.ok)
  assert.equal(existsSync(join(dir, '.backup.lock')), false)
})

test('backups are for a local SQLite file only', () => {
  assert.throws(() => core.databaseFile('libsql://example.turso.io'), /local SQLite file/)
  assert.throws(() => core.databaseFile(join(work, 'missing.db')), /No database file/)
})
