import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Business account directors.
 * A Business account request can list the company's other directors (full name, NRC or passport number, phone); the
 * customer making the request is the first director. Payload stores the array in its own tables, one for accounts and
 * one for account versions.
 *
 * Additive only: no existing column or row changes, no money moves, nothing touches the ledger. Atomic and safe to retry
 * (each table and index is created only if missing). Rolling back is refused while any director is recorded: they are
 * identity details staff need to approve the account, so roll forward with a fix instead. Running an older release on
 * the upgraded database: see docs/release-business-directors.md (hold Business intake and approvals until rolled forward).
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT business_directors;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT business_directors;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT business_directors;`); await db.run(sql`RELEASE SAVEPOINT business_directors;`) }
    throw error
  }
}
const exists = async (db: Db, type: 'table' | 'index', name: string) => (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = ${type} AND name = ${name};`))[0]?.n > 0
const ensure = async (db: Db, type: 'table' | 'index', name: string, statement: string) => { if (!(await exists(db, type, name))) await db.run(sql.raw(statement)) }

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    await ensure(db, 'table', 'accounts_directors', `CREATE TABLE \`accounts_directors\` (
      \`_order\` integer NOT NULL,
      \`_parent_id\` integer NOT NULL,
      \`id\` text PRIMARY KEY NOT NULL,
      \`full_name\` text,
      \`id_number\` text,
      \`phone\` text,
      FOREIGN KEY (\`_parent_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );`)
    await ensure(db, 'index', 'accounts_directors_order_idx', 'CREATE INDEX `accounts_directors_order_idx` ON `accounts_directors` (`_order`);')
    await ensure(db, 'index', 'accounts_directors_parent_id_idx', 'CREATE INDEX `accounts_directors_parent_id_idx` ON `accounts_directors` (`_parent_id`);')
    await ensure(db, 'table', '_accounts_v_version_directors', `CREATE TABLE \`_accounts_v_version_directors\` (
      \`_order\` integer NOT NULL,
      \`_parent_id\` integer NOT NULL,
      \`id\` integer PRIMARY KEY NOT NULL,
      \`full_name\` text,
      \`id_number\` text,
      \`phone\` text,
      \`_uuid\` text,
      FOREIGN KEY (\`_parent_id\`) REFERENCES \`_accounts_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );`)
    await ensure(db, 'index', '_accounts_v_version_directors_order_idx', 'CREATE INDEX `_accounts_v_version_directors_order_idx` ON `_accounts_v_version_directors` (`_order`);')
    await ensure(db, 'index', '_accounts_v_version_directors_parent_id_idx', 'CREATE INDEX `_accounts_v_version_directors_parent_id_idx` ON `_accounts_v_version_directors` (`_parent_id`);')
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    if (await exists(db, 'table', 'accounts_directors')) {
      const n = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM accounts_directors;`))[0]?.n ?? 0
      if (n > 0) throw new Error(`Rollback refused: ${n} Business account director record(s) exist. Roll forward with a fix instead.`)
      await db.run(sql`DROP TABLE \`accounts_directors\`;`)
    }
    if (await exists(db, 'table', '_accounts_v_version_directors')) await db.run(sql`DROP TABLE \`_accounts_v_version_directors\`;`)
  })
}
