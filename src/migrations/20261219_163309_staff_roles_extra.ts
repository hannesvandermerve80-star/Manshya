import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Extra staff roles (Phase 9, part 4): a branch on staff accounts, for tellers and branch admins. The new roles and
 * staff security events are select values only (no schema change). Atomic. Rolling back is refused while a staff account
 * holds one of the new roles or a branch (the old release would not understand them): roll forward with a fix instead.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT staff_roles_extra;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT staff_roles_extra;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT staff_roles_extra;`); await db.run(sql`RELEASE SAVEPOINT staff_roles_extra;`) }
    throw error
  }
}
const hasColumn = async (db: Db) => ((await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM pragma_table_info('admins') WHERE name = 'branch';`))[0]?.n ?? 0) > 0

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    if (await hasColumn(db)) return
    await db.run(sql`ALTER TABLE \`admins\` ADD \`branch\` text;`)
    await db.run(sql`CREATE INDEX \`admins_branch_idx\` ON \`admins\` (\`branch\`);`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const n = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`admins\` WHERE \`role\` IN ('bank-admin', 'branch-admin', 'risk', 'system-operator') OR (\`branch\` IS NOT NULL AND \`branch\` <> '');`))[0]?.n ?? 0
  if (n > 0) throw new Error('Refusing to roll back: staff accounts use the new roles or a branch. Roll forward with a fix instead.')
  await atomically(db, async () => {
    await db.run(sql`DROP INDEX IF EXISTS \`admins_branch_idx\`;`)
    await db.run(sql`ALTER TABLE \`admins\` DROP COLUMN \`branch\`;`)
  })
}
