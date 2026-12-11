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

function gate(client: LibsqlClient) {
  for (const method of ['execute', 'batch', 'executeMultiple'] as const) {
    const original = client[method].bind(client)
    client[method] = async (...args: unknown[]) => {
      // Wait while another posting's transaction is open on the connection.
      while (open && context.getStore()?.token !== open.token) await open.done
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
  try {
    return await context.run({ token }, async () => {
      await db.client!.execute('BEGIN IMMEDIATE')
      try {
        const result = await fn()
        await db.client!.execute('COMMIT')
        return result
      } catch (error) {
        try { await db.client!.execute('ROLLBACK') } catch (rollbackError) { payload.logger.error(`[ledger] rollback failed: ${rollbackError instanceof Error ? rollbackError.message : rollbackError}`) }
        throw error
      }
    })
  } finally {
    open = null
    finish()
  }
}
