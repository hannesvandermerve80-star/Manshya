import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Card payments are authorised against the processor token, so no two cards may ever share one: enforce it in the
 * database, not only in the hook. Empty tokens become NULL first (NULLs do not clash in a unique index). Existing
 * duplicates stop the migration with a clear message instead of silently picking a card. Idempotent and atomic.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT card_token_unique;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT card_token_unique;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT card_token_unique;`); await db.run(sql`RELEASE SAVEPOINT card_token_unique;`) }
    throw error
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    await db.run(sql`UPDATE \`cards\` SET \`processor_ref\` = NULL WHERE TRIM(\`processor_ref\`) = '';`)
    await db.run(sql`UPDATE \`cards\` SET \`processor_ref\` = TRIM(\`processor_ref\`) WHERE \`processor_ref\` <> TRIM(\`processor_ref\`);`)
    const dupes = await db.all<{ processor_ref: string; n: number }>(sql`SELECT \`processor_ref\`, COUNT(*) AS n FROM \`cards\` WHERE \`processor_ref\` IS NOT NULL GROUP BY \`processor_ref\` HAVING COUNT(*) > 1;`)
    if (dupes.length) throw new Error(`Cards share a processor reference (${dupes.length} reference(s)). Correct them with the card processor, then run the migration again.`)
    await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`cards_processor_ref_idx\` ON \`cards\` (\`processor_ref\`);`)
    await db.run(sql`CREATE INDEX IF NOT EXISTS \`_cards_v_version_version_processor_ref_idx\` ON \`_cards_v\` (\`version_processor_ref\`);`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    await db.run(sql`DROP INDEX IF EXISTS \`cards_processor_ref_idx\`;`)
    await db.run(sql`DROP INDEX IF EXISTS \`_cards_v_version_version_processor_ref_idx\`;`)
  })
}
