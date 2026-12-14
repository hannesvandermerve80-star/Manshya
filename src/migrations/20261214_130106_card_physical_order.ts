import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Physical card orders.
 * Records when a customer ordered the physical card for a Mastercard virtual card (cards.physical_ordered_at and its
 * version column), so a second plastic is never ordered by repeating the request.
 *
 * Additive only: one nullable column per table, no existing row changes, no money moves, nothing touches the ledger.
 * Atomic and safe to retry (a column is added only if missing). Rolling back is refused once any physical card has been
 * ordered: without the column a repeat request could order a second card, so roll forward with a fix instead.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT card_physical_order;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT card_physical_order;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT card_physical_order;`); await db.run(sql`RELEASE SAVEPOINT card_physical_order;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) =>
  (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    if (!(await hasColumn(db, 'cards', 'physical_ordered_at'))) await db.run(sql`ALTER TABLE \`cards\` ADD \`physical_ordered_at\` text;`)
    if (!(await hasColumn(db, '_cards_v', 'version_physical_ordered_at'))) await db.run(sql`ALTER TABLE \`_cards_v\` ADD \`version_physical_ordered_at\` text;`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    if (await hasColumn(db, 'cards', 'physical_ordered_at')) {
      const ordered = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`cards\` WHERE \`physical_ordered_at\` IS NOT NULL;`))[0]?.n ?? 0
      if (ordered > 0) throw new Error('Refusing to roll back: physical cards have been ordered. Roll forward with a fix instead.')
      await db.run(sql`ALTER TABLE \`cards\` DROP COLUMN \`physical_ordered_at\`;`)
    }
    if (await hasColumn(db, '_cards_v', 'version_physical_ordered_at')) await db.run(sql`ALTER TABLE \`_cards_v\` DROP COLUMN \`version_physical_ordered_at\`;`)
  })
}
