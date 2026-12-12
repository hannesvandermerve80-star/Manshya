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
    // Same whitespace rules as the card hook (JavaScript trim: spaces, tabs, line breaks and Unicode spaces), so a stored
    // token always equals what a later save of the same token produces.
    const tokens = await db.all<{ id: number; processor_ref: string }>(sql`SELECT \`id\`, \`processor_ref\` FROM \`cards\` WHERE \`processor_ref\` IS NOT NULL;`)
    for (const t of tokens) {
      const clean = t.processor_ref.trim()
      if (clean !== t.processor_ref) await db.run(sql`UPDATE \`cards\` SET \`processor_ref\` = ${clean || null} WHERE \`id\` = ${t.id};`)
    }
    const dupes = await db.all<{ processor_ref: string; n: number }>(sql`SELECT \`processor_ref\`, COUNT(*) AS n FROM \`cards\` WHERE \`processor_ref\` IS NOT NULL GROUP BY \`processor_ref\` HAVING COUNT(*) > 1;`)
    if (dupes.length) throw new Error(`Cards share a processor reference (${dupes.length} reference(s)). Correct them with the card processor, then run the migration again.`)
    await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`cards_processor_ref_idx\` ON \`cards\` (\`processor_ref\`);`)
    await db.run(sql`CREATE INDEX IF NOT EXISTS \`_cards_v_version_version_processor_ref_idx\` ON \`_cards_v\` (\`version_processor_ref\`);`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    // While card records exist the card release cannot be rolled back (its own migration refuses), so this index must
    // not be removed first either: refuse here too, inside the same write transaction.
    for (const table of ['holds', 'card_transactions']) {
      const exists = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${table};`))[0]?.n > 0
      const rows = exists ? (await db.all<{ n: number }>(sql.raw(`SELECT COUNT(*) AS n FROM \`${table}\`;`)))[0]?.n ?? 0 : 0
      if (Number(rows) > 0) throw new Error(`Refusing to roll back: the ${table} table has ${rows} record(s). Roll forward with a fix instead.`)
    }
    await db.run(sql`DROP INDEX IF EXISTS \`cards_processor_ref_idx\`;`)
    await db.run(sql`DROP INDEX IF EXISTS \`_cards_v_version_version_processor_ref_idx\`;`)
  })
}
