import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Fraud scoring (Phase 8 part 2): score, reasons, fingerprint and release fields on risk flags, and the time of the
 * last contact change on users. Additive only: existing flags keep their values; no money moves. Atomic. Rolling back
 * is refused once fraud flags exist: they are part of the audit trail.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT fraud_scoring;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT fraud_scoring;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT fraud_scoring;`); await db.run(sql`RELEASE SAVEPOINT fraud_scoring;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) => ((await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM pragma_table_info(${table}) WHERE name = ${column};`))[0]?.n ?? 0) > 0

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => { if (!(await hasColumn(db, 'risk_flags', 'score'))) await upStatements(db) })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const n = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`risk_flags\` WHERE \`rule\` IN ('fraud-review', 'fraud-blocked');`))[0]?.n ?? 0
  if (n > 0) throw new Error('Refusing to roll back: fraud flags exist. Roll forward with a fix instead.')
  await downStatements(db)
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`ALTER TABLE \`risk_flags\` ADD \`score\` numeric;`)
  await db.run(sql`ALTER TABLE \`risk_flags\` ADD \`reasons\` text;`)
  await db.run(sql`ALTER TABLE \`risk_flags\` ADD \`fingerprint\` text;`)
  await db.run(sql`ALTER TABLE \`risk_flags\` ADD \`cleared_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`risk_flags\` ADD \`cleared_at\` text;`)
  await db.run(sql`ALTER TABLE \`risk_flags\` ADD \`release_used_at\` text;`)
  await db.run(sql`CREATE INDEX \`risk_flags_fingerprint_idx\` ON \`risk_flags\` (\`fingerprint\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_cleared_by_idx\` ON \`risk_flags\` (\`cleared_by_id\`);`)
  await db.run(sql`ALTER TABLE \`_risk_flags_v\` ADD \`version_score\` numeric;`)
  await db.run(sql`ALTER TABLE \`_risk_flags_v\` ADD \`version_reasons\` text;`)
  await db.run(sql`ALTER TABLE \`_risk_flags_v\` ADD \`version_fingerprint\` text;`)
  await db.run(sql`ALTER TABLE \`_risk_flags_v\` ADD \`version_cleared_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`_risk_flags_v\` ADD \`version_cleared_at\` text;`)
  await db.run(sql`ALTER TABLE \`_risk_flags_v\` ADD \`version_release_used_at\` text;`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_fingerprint_idx\` ON \`_risk_flags_v\` (\`version_fingerprint\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_cleared_by_idx\` ON \`_risk_flags_v\` (\`version_cleared_by_id\`);`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`contact_changed_at\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_contact_changed_at\` text;`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_risk_flags\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`rule\` text NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`detail\` text,
  	\`transaction_reference\` text,
  	\`status\` text DEFAULT 'open',
  	\`note\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new_risk_flags\`("id", "rule", "account_id", "detail", "transaction_reference", "status", "note", "updated_at", "created_at") SELECT "id", "rule", "account_id", "detail", "transaction_reference", "status", "note", "updated_at", "created_at" FROM \`risk_flags\`;`)
  await db.run(sql`DROP TABLE \`risk_flags\`;`)
  await db.run(sql`ALTER TABLE \`__new_risk_flags\` RENAME TO \`risk_flags\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`risk_flags_account_idx\` ON \`risk_flags\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_updated_at_idx\` ON \`risk_flags\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_created_at_idx\` ON \`risk_flags\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`__new__risk_flags_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_rule\` text NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_detail\` text,
  	\`version_transaction_reference\` text,
  	\`version_status\` text DEFAULT 'open',
  	\`version_note\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new__risk_flags_v\`("id", "parent_id", "version_rule", "version_account_id", "version_detail", "version_transaction_reference", "version_status", "version_note", "version_updated_at", "version_created_at", "created_at", "updated_at") SELECT "id", "parent_id", "version_rule", "version_account_id", "version_detail", "version_transaction_reference", "version_status", "version_note", "version_updated_at", "version_created_at", "created_at", "updated_at" FROM \`_risk_flags_v\`;`)
  await db.run(sql`DROP TABLE \`_risk_flags_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__risk_flags_v\` RENAME TO \`_risk_flags_v\`;`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_parent_idx\` ON \`_risk_flags_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_account_idx\` ON \`_risk_flags_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_updated_at_idx\` ON \`_risk_flags_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_created_at_idx\` ON \`_risk_flags_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_created_at_idx\` ON \`_risk_flags_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_updated_at_idx\` ON \`_risk_flags_v\` (\`updated_at\`);`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`contact_changed_at\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_contact_changed_at\`;`)
}
