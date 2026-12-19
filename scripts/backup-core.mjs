/**
 * Backup and restore of Manshya's SQLite database, with Node's built-in modules only (node:sqlite, node:crypto, node:fs),
 * so it runs the same in the app, on a server shell and in a recovery drill. Used by scripts/backup.mjs,
 * scripts/restore.mjs and scripts/dr-drill.mjs; see docs/backup-recovery.md.
 *
 * - A snapshot is taken with VACUUM INTO: one read transaction, so it is consistent even while the bank is posting
 *   (the database runs in WAL mode), and it never blocks writers for long.
 * - Every snapshot is checked (PRAGMA integrity_check, foreign keys) before it is kept.
 * - Kept snapshots are encrypted with AES-256-GCM (BACKUP_ENCRYPTION_KEY, 64 hex characters). The format is
 *   "MNSYBK1\n" + 12-byte IV + ciphertext + 16-byte tag; the tag makes any change to the file detectable.
 * - A manifest beside each backup records its size, SHA-256 and what it contains.
 */
import { DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { copyFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hostname } from 'node:os'

export const MAGIC = Buffer.from('MNSYBK1\n')
const CHUNK = 1 << 20

/** The database file from an argument or DATABASE_URL (file:...). */
export function databaseFile(arg) {
  const f = arg ?? (process.env.DATABASE_URL ?? '').replace(/^file:/, '')
  if (!f) throw new Error('Give the database file, or set DATABASE_URL=file:...')
  if (/^(libsql|https?|wss?):/i.test(f)) throw new Error('Backups are for a local SQLite file. A remote database is backed up by its provider.')
  if (!existsSync(f)) throw new Error(`No database file at ${f}.`)
  return f
}

/** The encryption key from BACKUP_ENCRYPTION_KEY (64 hex characters), or null if not set. Refuses a malformed key. */
export function backupKey(env = process.env) {
  const k = (env.BACKUP_ENCRYPTION_KEY ?? '').trim()
  if (!k) return null
  if (!/^[0-9a-fA-F]{64}$/.test(k)) throw new Error('BACKUP_ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate one with: openssl rand -hex 32')
  return Buffer.from(k, 'hex')
}

/** A consistent copy of `source` at `dest`, taken in one read transaction. */
export function snapshot(source, dest) {
  if (existsSync(dest)) throw new Error(`${dest} already exists.`)
  mkdirSync(dirname(dest), { recursive: true })
  const db = new DatabaseSync(source, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    db.prepare('VACUUM INTO ?').run(dest)
  } finally { db.close() }
}

/** Integrity of a database file: SQLite's own check, foreign keys, and how many rows the money tables hold. */
export function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all().map(r => Object.values(r)[0]).join('; ')
    const foreignKeyProblems = db.prepare('PRAGMA foreign_key_check').all().length
    const has = t => !!db.prepare(`SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t)
    const count = t => (has(t) ? Number(db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n) : null)
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map(r => r.name)
    const rows = Object.fromEntries(tables.map(t => [t, count(t)]))
    const migrations = has('payload_migrations') ? db.prepare(`SELECT name FROM payload_migrations WHERE name <> 'dev' ORDER BY name DESC LIMIT 1`).get()?.name ?? null : null
    const totals = has('journal_entries_lines')
      ? db.prepare(`SELECT j.currency AS currency, SUM(COALESCE(l.debit, 0)) AS debits, SUM(COALESCE(l.credit, 0)) AS credits FROM journal_entries_lines l JOIN journal_entries j ON j.id = l._parent_id GROUP BY j.currency ORDER BY j.currency`).all().map(r => ({ currency: r.currency, debits: Number(r.debits), credits: Number(r.credits) }))
      : []
    const balances = has('accounts') ? db.prepare(`SELECT COALESCE(currency, 'ZMW') AS currency, SUM(COALESCE(balance, 0)) AS total, COUNT(*) AS n FROM accounts GROUP BY COALESCE(currency, 'ZMW') ORDER BY 1`).all().map(r => ({ currency: r.currency, total: Number(r.total), accounts: Number(r.n) })) : []
    return { ok: integrity === 'ok' && foreignKeyProblems === 0, integrity, foreignKeyProblems, latestMigration: migrations, rows, ledgerTotals: totals, customerBalances: balances }
  } finally { db.close() }
}

export function sha256File(file) {
  const h = createHash('sha256'), fd = openSync(file, 'r'), buf = Buffer.alloc(CHUNK)
  try { for (let n; (n = readSync(fd, buf, 0, CHUNK, null)) > 0;) h.update(buf.subarray(0, n)) } finally { closeSync(fd) }
  return h.digest('hex')
}

/** Encrypts `plain` to `out` (AES-256-GCM). */
export function encryptFile(plain, out, key) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  cipher.setAAD(MAGIC)
  const src = openSync(plain, 'r'), dst = openSync(out, 'wx'), buf = Buffer.alloc(CHUNK)
  try {
    writeSync(dst, MAGIC); writeSync(dst, iv)
    for (let n; (n = readSync(src, buf, 0, CHUNK, null)) > 0;) writeSync(dst, cipher.update(buf.subarray(0, n)))
    writeSync(dst, cipher.final()); writeSync(dst, cipher.getAuthTag())
  } finally { closeSync(src); closeSync(dst) }
}

/** Decrypts `enc` to `out`. Throws (and removes the partial output) if the key is wrong or the file was changed. */
export function decryptFile(enc, out, key) {
  // Size from the open file itself, so the file read is the file measured.
  const src = openSync(enc, 'r'), size = fstatSync(src).size
  if (size < MAGIC.length + 12 + 16) { closeSync(src); throw new Error('This is not a Manshya backup (too short).') }
  const head = Buffer.alloc(MAGIC.length + 12); readSync(src, head, 0, head.length, 0)
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) { closeSync(src); throw new Error('This is not an encrypted Manshya backup.') }
  const tag = Buffer.alloc(16); readSync(src, tag, 0, 16, size - 16)
  const decipher = createDecipheriv('aes-256-gcm', key, head.subarray(MAGIC.length), { authTagLength: 16 })
  decipher.setAAD(MAGIC); decipher.setAuthTag(tag)
  const dst = openSync(out, 'wx'), buf = Buffer.alloc(CHUNK)
  let pos = head.length, ok = false
  try {
    while (pos < size - 16) {
      const n = readSync(src, buf, 0, Math.min(CHUNK, size - 16 - pos), pos)
      pos += n
      writeSync(dst, decipher.update(buf.subarray(0, n)))
    }
    writeSync(dst, decipher.final())
    ok = true
  } catch {
    throw new Error('The backup could not be decrypted: wrong key, or the file has been changed or damaged.')
  } finally {
    closeSync(src); closeSync(dst)
    if (!ok) rmSync(out, { force: true })
  }
}

export const isEncrypted = file => { const fd = openSync(file, 'r'), b = Buffer.alloc(MAGIC.length); try { readSync(fd, b, 0, b.length, 0) } finally { closeSync(fd) } return b.equals(MAGIC) }
export const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
export const manifestOf = artifact => `${artifact}.json`
export const readManifest = artifact => JSON.parse(readFileSync(manifestOf(artifact), 'utf8'))
export function writeJson(file, value) { const tmp = `${file}.tmp`; writeFileSync(tmp, JSON.stringify(value, null, 2)); renameSync(tmp, file) }

/** Backups in `dir`, newest first. */
export const listBackups = dir => (existsSync(dir) ? readdirSync(dir).filter(f => /^manshya-\d{8}T\d{6}Z\.db(\.enc)?$/.test(f)).sort().reverse().map(f => join(dir, f)) : [])

/** Keeps the newest `keep` backups (and their manifests) in `dir`; removes the rest. Returns the removed files. */
export function prune(dir, keep) {
  const removed = []
  for (const f of listBackups(dir).slice(Math.max(1, keep))) { rmSync(f, { force: true }); rmSync(manifestOf(f), { force: true }); removed.push(basename(f)) }
  return removed
}


const VERIFY = join(dirname(fileURLToPath(import.meta.url)), 'verify-books.mjs')

/** Runs the independent books audit on a database file. Never throws: returns { ok, failed, error }. */
export function auditBooks(file) {
  try {
    const out = execFileSync(process.execPath, ['--no-warnings', VERIFY, file, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 })
    const r = JSON.parse(out)
    return { ok: r.ok, failed: r.checks.filter(c => !c.ok).map(c => c.name) }
  } catch (e) {
    const out = String(e?.stdout ?? '')
    try { const r = JSON.parse(out); return { ok: false, failed: r.checks.filter(c => !c.ok).map(c => c.name) } } catch { return { ok: false, failed: [], error: String(e?.stderr ?? e?.message ?? e).slice(0, 300) } }
  }
}

/**
 * Creates the lock file atomically (it records when it was taken). A lock taken over two hours ago belonged to a backup
 * that died, and is taken over; an unreadable lock counts as stale.
 */
function takeLock(lock) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { const fd = openSync(lock, 'wx'); writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() })); closeSync(fd); return } catch (e) {
      if (e?.code !== 'EEXIST') throw e
      let at = 0
      try { at = Number(JSON.parse(readFileSync(lock, 'utf8')).at) || 0 } catch { at = 0 }
      if (Date.now() - at < 2 * 3_600_000) throw new Error('Another backup is running (lock file present). If none is, remove .backup.lock.')
      rmSync(lock, { force: true })
    }
  }
  throw new Error('Could not take the backup lock.')
}

export const keyFingerprint = key => (key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : null)

/**
 * Takes a backup of `db` into `dir`: snapshot, integrity check, books audit, encryption (when a key is given),
 * manifest, retention. A snapshot that fails SQLite's integrity check is not kept. A failed books audit is recorded in
 * the manifest (the backup is still kept: it is the evidence) and returned as books.ok = false.
 */
export function makeBackup({ db, dir, key, keep = 14, now = new Date() }) {
  const started = Date.now()
  mkdirSync(dir, { recursive: true })
  const lock = join(dir, '.backup.lock')
  takeLock(lock)
  const id = `manshya-${stamp(now)}`
  const part = join(dir, `.${id}.db.part`)
  try {
    rmSync(part, { force: true })
    snapshot(db, part)
    const content = inspect(part)
    if (!content.ok) throw new Error(`The snapshot failed its integrity check (${content.integrity}; ${content.foreignKeyProblems} foreign key problems). Nothing was kept.`)
    const books = auditBooks(part)
    const artifact = join(dir, key ? `${id}.db.enc` : `${id}.db`)
    if (key) { encryptFile(part, artifact, key); rmSync(part) } else renameSync(part, artifact)
    const manifest = {
      format: 1, id, createdAt: now.toISOString(), host: hostname(), database: basename(db), artifact: basename(artifact),
      bytes: statSync(artifact).size, sha256: sha256File(artifact), encrypted: !!key, keyFingerprint: keyFingerprint(key),
      content, books, durationMs: Date.now() - started,
    }
    writeJson(manifestOf(artifact), manifest)
    const removed = prune(dir, keep)
    writeJson(join(dir, 'latest.json'), { at: manifest.createdAt, artifact: manifest.artifact, bytes: manifest.bytes, sha256: manifest.sha256, encrypted: manifest.encrypted, integrity: content.integrity, books: books.ok, booksFailed: books.failed, kept: listBackups(dir).length, removed })
    return { artifact, manifest, removed }
  } finally { rmSync(part, { force: true }); rmSync(lock, { force: true }) }
}

/**
 * Restores a backup to `target`. Checks the manifest's SHA-256, decrypts, checks integrity and audits the books on
 * the restored copy before it replaces anything. An existing target (with its -wal and -shm files) is kept beside it as
 * `<target>.before-restore-<time>`, and only with `force`. Stop the bank before restoring over its database.
 */
export function restoreBackup({ artifact, target, key, force = false, acceptBooksFailure = false, now = new Date() }) {
  const started = Date.now()
  if (!existsSync(artifact)) throw new Error(`No backup at ${artifact}.`)
  let manifest = null
  if (existsSync(manifestOf(artifact))) {
    manifest = readManifest(artifact)
    const actual = sha256File(artifact)
    if (actual !== manifest.sha256) throw new Error(`The backup does not match its manifest (SHA-256 ${actual.slice(0, 12)}… ≠ ${String(manifest.sha256).slice(0, 12)}…). It has been changed or damaged.`)
  }
  if (existsSync(target) && !force) throw new Error(`${target} exists. Stop the bank, then restore with --force (the current file is kept beside it).`)
  mkdirSync(dirname(target), { recursive: true })
  const part = `${target}.restore-${stamp(now)}.part`
  rmSync(part, { force: true })
  try {
    if (isEncrypted(artifact)) {
      if (!key) throw new Error('This backup is encrypted. Set BACKUP_ENCRYPTION_KEY to the key it was made with.')
      if (manifest?.keyFingerprint && manifest.keyFingerprint !== keyFingerprint(key)) throw new Error('BACKUP_ENCRYPTION_KEY is not the key this backup was made with.')
      decryptFile(artifact, part, key)
    } else copyFileSync(artifact, part)
    const content = inspect(part)
    if (!content.ok) throw new Error(`The restored copy failed its integrity check (${content.integrity}). Nothing was replaced.`)
    const books = auditBooks(part)
    if (!books.ok && !acceptBooksFailure) throw new Error(`The restored copy fails the books audit (${books.failed.join('; ') || books.error}). Nothing was replaced. Investigate, or restore it anyway with --accept-books-failure.`)
    let keptAs = null
    if (existsSync(target)) {
      keptAs = `${target}.before-restore-${stamp(now)}`
      renameSync(target, keptAs)
      for (const s of ['-wal', '-shm']) if (existsSync(target + s)) renameSync(target + s, keptAs + s)
    }
    renameSync(part, target)
    return { target, keptAs, content, books, manifest, durationMs: Date.now() - started }
  } finally { rmSync(part, { force: true }) }
}
