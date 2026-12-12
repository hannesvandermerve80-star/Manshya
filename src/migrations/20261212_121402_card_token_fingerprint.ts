import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Card transactions keep a SHA-256 fingerprint of the processor token each message named, so a retried message can be
 * matched to its original even when the token named no card. Atomic and safe to retry in both directions.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT card_token_fingerprint;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT card_token_fingerprint;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT card_token_fingerprint;`); await db.run(sql`RELEASE SAVEPOINT card_token_fingerprint;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    if (!(await hasColumn(db, 'card_transactions', 'card_token_hash'))) await db.run(sql`ALTER TABLE \`card_transactions\` ADD \`card_token_hash\` text;`)
    if (!(await hasColumn(db, '_card_transactions_v', 'version_card_token_hash'))) await db.run(sql`ALTER TABLE \`_card_transactions_v\` ADD \`version_card_token_hash\` text;`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    if (await hasColumn(db, 'card_transactions', 'card_token_hash')) await db.run(sql`ALTER TABLE \`card_transactions\` DROP COLUMN \`card_token_hash\`;`)
    if (await hasColumn(db, '_card_transactions_v', 'version_card_token_hash')) await db.run(sql`ALTER TABLE \`_card_transactions_v\` DROP COLUMN \`version_card_token_hash\`;`)
  })
}
