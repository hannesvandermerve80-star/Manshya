import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Withdrawal requests and bill payments keep the hold that reserved their funds when the customer asked (hold_id).
 * Holds gain the sources "withdrawal" and "bill-payment" (a text column: no schema change needed for that).
 *
 * Atomic and safe to retry in both directions. Rolling back is refused while any request still has funds reserved (an
 * active, unexpired hold):
 * the previous release would neither spend nor release those holds, so the money would stay reserved until expiry.
 * The rollback keeps the (nullable) columns and only clears them: SQLite cannot drop a column with a foreign key
 * without rebuilding the table, and the previous release ignores the extra column.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT payment_holds;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT payment_holds;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT payment_holds;`); await db.run(sql`RELEASE SAVEPOINT payment_holds;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)

const columns: [table: string, column: string, index: string][] = [
  ['withdrawal_requests', 'hold_id', 'withdrawal_requests_hold_idx'],
  ['_withdrawal_requests_v', 'version_hold_id', '_withdrawal_requests_v_version_version_hold_idx'],
  ['bill_payments', 'hold_id', 'bill_payments_hold_idx'],
  ['_bill_payments_v', 'version_hold_id', '_bill_payments_v_version_version_hold_idx'],
]

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    for (const [table, column, index] of columns) {
      if (!(await hasColumn(db, table, column))) await db.run(sql.raw(`ALTER TABLE \`${table}\` ADD \`${column}\` integer REFERENCES holds(id);`))
      await db.run(sql.raw(`CREATE INDEX IF NOT EXISTS \`${index}\` ON \`${table}\` (\`${column}\`);`))
    }
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    // Only holds that still reserve funds count: an expired hold reserves nothing.
    const reserved = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM holds WHERE source IN ('withdrawal', 'bill-payment') AND status = 'active' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`)
    if ((reserved[0]?.n ?? 0) > 0) throw new Error('Withdrawal requests or bill payments still have funds reserved. Pay or reject them (or let the holds expire) before rolling back, or roll forward with a fix.')
    for (const [table, column, index] of columns) {
      await db.run(sql.raw(`DROP INDEX IF EXISTS \`${index}\`;`))
      if (await hasColumn(db, table, column)) await db.run(sql.raw(`UPDATE \`${table}\` SET \`${column}\` = NULL;`))
    }
  })
}
