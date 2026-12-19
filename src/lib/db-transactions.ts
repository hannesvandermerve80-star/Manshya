import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { Payload } from 'payload'
import { sql } from '@payloadcms/db-sqlite'

/**
 * Database transactions for ledger postings on SQLite.
 *
 * Payload's own transactions stay off for the rest of the app (several hooks write without passing their request,
 * which is only safe without transactions). A ledger posting instead runs BEGIN IMMEDIATE … COMMIT / ROLLBACK on the
 * one shared database connection, so the balance, the transaction row and the journal commit or roll back together.
 *
 * While a posting's transaction is open, every other database statement in the process waits until it has finished.
 * Statements belong to a posting only if they run inside it (tracked with AsyncLocalStorage and a per-posting token),
 * so no other request's write can ever join a posting's transaction or be undone by its rollback, and two writers
 * never contend for the SQLite lock. Ledger postings themselves are serialised by the ledger lock.
 */
type LibsqlClient = { execute: (...a: unknown[]) => Promise<unknown>; batch: (...a: unknown[]) => Promise<unknown>; executeMultiple: (...a: unknown[]) => Promise<unknown> }
type SqliteAdapter = { name?: string; client?: LibsqlClient; drizzle?: { run: (q: unknown) => Promise<unknown> }; __ledgerGate?: boolean }

const context = new AsyncLocalStorage<{ token: string }>()
let open: { token: string; done: Promise<void> } | null = null
/** Set when a failed ROLLBACK left the connection in an unknown state: every statement is refused until restart. */
let fenced: string | null = null

function gate(client: LibsqlClient) {
  for (const method of ['execute', 'batch', 'executeMultiple'] as const) {
    const original = client[method].bind(client)
    client[method] = async (...args: unknown[]) => {
      // Wait while another posting's transaction is open on the connection.
      while (open && context.getStore()?.token !== open.token) await open.done
      if (fenced) throw new Error(`Database connection unavailable: ${fenced}`)
      return original(...args)
    }
  }
}

/**
 * Call once from onInit: WAL journal, a busy timeout for other processes (such as migrations), and the gate.
 * Only for a local SQLite file. A remote libSQL URL sends each statement on its own stream, so BEGIN / COMMIT on the
 * shared client would not hold a transaction; there the gate stays off and money services refuse to run (503).
 */
export async function prepareSqlite(payload: Payload, databaseUrl: string) {
  const db = payload.db as unknown as SqliteAdapter
  if (db.name !== 'sqlite' || !db.drizzle || !db.client || db.__ledgerGate) return
  if (!databaseUrl.startsWith('file:')) {
    payload.logger.error('[ledger] DATABASE_URL is not a local SQLite file: ledger transactions are unavailable, so money services are off.')
    return
  }
  await db.drizzle.run(sql`PRAGMA journal_mode = WAL`)
  await db.drizzle.run(sql`PRAGMA busy_timeout = 5000`)
  gate(db.client)
  db.__ledgerGate = true
}

/** True when ledger transactions are available on this database. */
export const ledgerTransactionsReady = (payload: Payload) => (payload.db as unknown as SqliteAdapter).__ledgerGate === true

/** True when the current code runs inside the open ledger transaction (so a nested call must join it, not wait for it). */
export const insideLedgerTransaction = () => { const store = context.getStore(); return !!store && !!open && store.token === open.token }

/**
 * Run `fn` in one SQLite transaction on the shared connection. The caller must hold the ledger lock.
 * Throws if the database has not been prepared (no transaction is possible).
 */
export async function inSqliteTransaction<T>(payload: Payload, fn: () => Promise<T>): Promise<T> {
  const db = payload.db as unknown as SqliteAdapter
  if (!db.__ledgerGate || !db.client) throw new Error('Ledger transactions are not available on this database.')
  const token = randomUUID()
  let finish!: () => void
  open = { token, done: new Promise<void>(resolve => { finish = resolve }) }
  let result: T
  try {
    result = await context.run({ token }, async () => {
      await db.client!.execute('BEGIN IMMEDIATE')
      try {
        const result = await fn()
        await db.client!.execute('COMMIT')
        return result
      } catch (error) {
        await rollbackOrFence(payload, db.client!)
        throw error
      }
    })
  } finally {
    open = null
    finish()
  }
  // One turn of the event loop after each posting. The SQLite driver frees a statement's native memory only in a
  // finalizer, and finalizers run between event-loop turns. A batch of postings (scheduled transfers, monthly
  // interest, a script) chains promises without ever yielding, so without this its memory grows by about 0.4 MB per
  // posting until the batch ends (measured: 2.3 GB for 3,000 postings). Requests already yield; this costs well under
  // a millisecond.
  await new Promise<void>(resolve => setImmediate(resolve))
  return result
}

/**
 * Roll back, then prove the connection is out of the transaction before anything else may use it: SQLite refuses
 * BEGIN inside an open transaction, so a BEGIN that succeeds (and is rolled back at once) shows it is clear. If that
 * cannot be shown, the connection is fenced: every later statement fails instead of running inside a transaction
 * that may still be open. A restart opens a fresh connection.
 */
export async function rollbackOrFence(payload: Payload, client: LibsqlClient) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { await client.execute('ROLLBACK') } catch { /* no transaction, or the rollback failed: the probe decides */ }
    try {
      await client.execute('BEGIN')
      await client.execute('ROLLBACK')
      return
    } catch (probeError) {
      payload.logger.error(`[ledger] transaction still open after rollback (attempt ${attempt + 1}): ${probeError instanceof Error ? probeError.message : probeError}`)
    }
  }
  fenced = 'a ledger transaction could not be rolled back; restart the service'
  payload.logger.fatal('[ledger] database connection fenced: a transaction could not be rolled back. Restart the service.')
}

/** For tests only: whether the connection is fenced, and a way to clear it after a deliberate fence. */
export const isFenced = () => fenced !== null
export const resetFenceForTests = () => { fenced = null }
