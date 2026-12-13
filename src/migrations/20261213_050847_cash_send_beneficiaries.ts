import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Cash Send and structured beneficiaries.
 * - Cash codes gain a hashed withdrawal PIN, a wrong-PIN count, the hold that reserves their amount and the sender's
 *   request key (unique, so a repeated request cannot reserve twice).
 * - Beneficiaries gain a nickname and structured bank details (country, bank code and name, account number).
 * Holds gain a "cash-send" source and cash codes a "blocked" status: select values, stored as text, so no DDL.
 *
 * Atomic and safe to retry in both directions (each column is added only if missing). Rolling back is refused while any
 * Cash Send code (a code with a PIN or a hold) or any structured bank beneficiary exists: they hold reserved money and
 * payout instructions. Otherwise the rollback keeps the nullable columns, which the previous release ignores, instead of
 * rebuilding the tables.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT cash_send;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT cash_send;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT cash_send;`); await db.run(sql`RELEASE SAVEPOINT cash_send;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)
const hasIndex = async (db: Db, name: string) => (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = ${name};`))[0]?.n > 0
const add = async (db: Db, table: string, column: string, definition: string) => { if (!(await hasColumn(db, table, column))) await db.run(sql.raw(`ALTER TABLE \`${table}\` ADD \`${column}\` ${definition};`)) }
const index = async (db: Db, name: string, statement: string) => { if (!(await hasIndex(db, name))) await db.run(sql.raw(statement)) }

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    for (const [t, prefix] of [['beneficiaries', ''], ['_beneficiaries_v', 'version_']] as const) {
      for (const c of ['nickname', 'country', 'bank_code', 'bank_name', 'bank_account_number']) await add(db, t, `${prefix}${c}`, 'text')
    }
    for (const [t, prefix] of [['cash_out_codes', ''], ['_cash_out_codes_v', 'version_']] as const) {
      await add(db, t, `${prefix}pin_hash`, 'text')
      await add(db, t, `${prefix}pin_fails`, 'numeric DEFAULT 0')
      await add(db, t, `${prefix}hold_id`, 'integer REFERENCES holds(id)')
      await add(db, t, `${prefix}request_key`, 'text')
    }
    await index(db, 'cash_out_codes_hold_idx', 'CREATE INDEX `cash_out_codes_hold_idx` ON `cash_out_codes` (`hold_id`);')
    await index(db, 'cash_out_codes_request_key_idx', 'CREATE UNIQUE INDEX `cash_out_codes_request_key_idx` ON `cash_out_codes` (`request_key`);')
    await index(db, '_cash_out_codes_v_version_version_hold_idx', 'CREATE INDEX `_cash_out_codes_v_version_version_hold_idx` ON `_cash_out_codes_v` (`version_hold_id`);')
    await index(db, '_cash_out_codes_v_version_version_request_key_idx', 'CREATE INDEX `_cash_out_codes_v_version_version_request_key_idx` ON `_cash_out_codes_v` (`version_request_key`);')
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    if (await hasColumn(db, 'cash_out_codes', 'pin_hash')) {
      const sends = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM cash_out_codes WHERE pin_hash IS NOT NULL OR hold_id IS NOT NULL;`))[0]?.n ?? 0
      if (sends > 0) throw new Error(`Rollback refused: ${sends} Cash Send code(s) exist. They reserve customer money; roll forward with a fix instead.`)
    }
    if (await hasColumn(db, 'beneficiaries', 'bank_code')) {
      const bens = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM beneficiaries WHERE bank_code IS NOT NULL;`))[0]?.n ?? 0
      if (bens > 0) throw new Error(`Rollback refused: ${bens} bank beneficiary record(s) use the structured bank details. Roll forward with a fix instead.`)
    }
    // Nothing else to undo: the nullable columns stay (the previous release ignores them).
  })
}
