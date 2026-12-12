import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Compliance: sanctions list, screening hits and the compliance log tables, and KYC level fields on customers
 * (existing customers start at "standard").
 *
 * Atomic and safe to retry in both directions. Rolling back is refused while any compliance record exists (list
 * entries, screening hits, log entries): they are the bank's compliance audit trail. Otherwise the rollback keeps the
 * empty tables and nullable columns (the previous release ignores them), which avoids rebuilding the users table and
 * Payload's shared document-lock table.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT compliance;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT compliance;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT compliance;`); await db.run(sql`RELEASE SAVEPOINT compliance;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n > 0
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)
const created = ['sanctions_entries', 'sanctions_entries_rels', '_sanctions_entries_v', '_sanctions_entries_v_rels', 'screening_hits', 'screening_hits_rels', '_screening_hits_v', '_screening_hits_v_rels', 'compliance_log', 'compliance_log_rels', '_compliance_log_v', '_compliance_log_v_rels']

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    const present = await Promise.all(created.map(t => tableExists(db, t)))
    if (present.some(Boolean) && !present.every(Boolean)) throw new Error('The compliance tables are partly present. Restore the database from backup before retrying.')
    if (!present.every(Boolean)) {
    await db.run(sql`CREATE TABLE \`sanctions_entries\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`name\` text NOT NULL,
    	\`aliases\` text,
    	\`list_source\` text NOT NULL,
    	\`active\` integer DEFAULT true,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
    );
    `)
    await db.run(sql`CREATE INDEX \`sanctions_entries_updated_at_idx\` ON \`sanctions_entries\` (\`updated_at\`);`)
    await db.run(sql`CREATE INDEX \`sanctions_entries_created_at_idx\` ON \`sanctions_entries\` (\`created_at\`);`)
    await db.run(sql`CREATE TABLE \`sanctions_entries_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`sanctions_entries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`sanctions_entries_rels_order_idx\` ON \`sanctions_entries_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`sanctions_entries_rels_parent_idx\` ON \`sanctions_entries_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`sanctions_entries_rels_path_idx\` ON \`sanctions_entries_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`sanctions_entries_rels_admins_id_idx\` ON \`sanctions_entries_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`sanctions_entries_rels_users_id_idx\` ON \`sanctions_entries_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`_sanctions_entries_v\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`parent_id\` integer,
    	\`version_name\` text NOT NULL,
    	\`version_aliases\` text,
    	\`version_list_source\` text NOT NULL,
    	\`version_active\` integer DEFAULT true,
    	\`version_updated_at\` text,
    	\`version_created_at\` text,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`sanctions_entries\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_parent_idx\` ON \`_sanctions_entries_v\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_version_version_updated_at_idx\` ON \`_sanctions_entries_v\` (\`version_updated_at\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_version_version_created_at_idx\` ON \`_sanctions_entries_v\` (\`version_created_at\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_created_at_idx\` ON \`_sanctions_entries_v\` (\`created_at\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_updated_at_idx\` ON \`_sanctions_entries_v\` (\`updated_at\`);`)
    await db.run(sql`CREATE TABLE \`_sanctions_entries_v_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`_sanctions_entries_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_rels_order_idx\` ON \`_sanctions_entries_v_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_rels_parent_idx\` ON \`_sanctions_entries_v_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_rels_path_idx\` ON \`_sanctions_entries_v_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_rels_admins_id_idx\` ON \`_sanctions_entries_v_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`_sanctions_entries_v_rels_users_id_idx\` ON \`_sanctions_entries_v_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`screening_hits\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`user_id\` integer NOT NULL,
    	\`entry_id\` integer NOT NULL,
    	\`screened_name\` text NOT NULL,
    	\`listed_name\` text NOT NULL,
    	\`status\` text DEFAULT 'open' NOT NULL,
    	\`decision_note\` text,
    	\`decided_by_id\` integer,
    	\`decided_at\` text,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`entry_id\`) REFERENCES \`sanctions_entries\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`screening_hits_user_idx\` ON \`screening_hits\` (\`user_id\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_entry_idx\` ON \`screening_hits\` (\`entry_id\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_status_idx\` ON \`screening_hits\` (\`status\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_decided_by_idx\` ON \`screening_hits\` (\`decided_by_id\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_updated_at_idx\` ON \`screening_hits\` (\`updated_at\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_created_at_idx\` ON \`screening_hits\` (\`created_at\`);`)
    await db.run(sql`CREATE TABLE \`screening_hits_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`screening_hits\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`screening_hits_rels_order_idx\` ON \`screening_hits_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_rels_parent_idx\` ON \`screening_hits_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_rels_path_idx\` ON \`screening_hits_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_rels_admins_id_idx\` ON \`screening_hits_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`screening_hits_rels_users_id_idx\` ON \`screening_hits_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`_screening_hits_v\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`parent_id\` integer,
    	\`version_user_id\` integer NOT NULL,
    	\`version_entry_id\` integer NOT NULL,
    	\`version_screened_name\` text NOT NULL,
    	\`version_listed_name\` text NOT NULL,
    	\`version_status\` text DEFAULT 'open' NOT NULL,
    	\`version_decision_note\` text,
    	\`version_decided_by_id\` integer,
    	\`version_decided_at\` text,
    	\`version_updated_at\` text,
    	\`version_created_at\` text,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`screening_hits\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_entry_id\`) REFERENCES \`sanctions_entries\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_parent_idx\` ON \`_screening_hits_v\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_version_version_user_idx\` ON \`_screening_hits_v\` (\`version_user_id\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_version_version_entry_idx\` ON \`_screening_hits_v\` (\`version_entry_id\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_version_version_status_idx\` ON \`_screening_hits_v\` (\`version_status\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_version_version_decided_by_idx\` ON \`_screening_hits_v\` (\`version_decided_by_id\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_version_version_updated_at_idx\` ON \`_screening_hits_v\` (\`version_updated_at\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_version_version_created_at_idx\` ON \`_screening_hits_v\` (\`version_created_at\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_created_at_idx\` ON \`_screening_hits_v\` (\`created_at\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_updated_at_idx\` ON \`_screening_hits_v\` (\`updated_at\`);`)
    await db.run(sql`CREATE TABLE \`_screening_hits_v_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`_screening_hits_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_rels_order_idx\` ON \`_screening_hits_v_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_rels_parent_idx\` ON \`_screening_hits_v_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_rels_path_idx\` ON \`_screening_hits_v_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_rels_admins_id_idx\` ON \`_screening_hits_v_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`_screening_hits_v_rels_users_id_idx\` ON \`_screening_hits_v_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`compliance_log\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`kind\` text NOT NULL,
    	\`user_id\` integer,
    	\`staff_id\` integer,
    	\`detail\` text NOT NULL,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`staff_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`compliance_log_kind_idx\` ON \`compliance_log\` (\`kind\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_user_idx\` ON \`compliance_log\` (\`user_id\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_staff_idx\` ON \`compliance_log\` (\`staff_id\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_updated_at_idx\` ON \`compliance_log\` (\`updated_at\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_created_at_idx\` ON \`compliance_log\` (\`created_at\`);`)
    await db.run(sql`CREATE TABLE \`compliance_log_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`compliance_log\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`compliance_log_rels_order_idx\` ON \`compliance_log_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_rels_parent_idx\` ON \`compliance_log_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_rels_path_idx\` ON \`compliance_log_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_rels_admins_id_idx\` ON \`compliance_log_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`compliance_log_rels_users_id_idx\` ON \`compliance_log_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`_compliance_log_v\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`parent_id\` integer,
    	\`version_kind\` text NOT NULL,
    	\`version_user_id\` integer,
    	\`version_staff_id\` integer,
    	\`version_detail\` text NOT NULL,
    	\`version_updated_at\` text,
    	\`version_created_at\` text,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`compliance_log\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_staff_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_parent_idx\` ON \`_compliance_log_v\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_version_version_kind_idx\` ON \`_compliance_log_v\` (\`version_kind\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_version_version_user_idx\` ON \`_compliance_log_v\` (\`version_user_id\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_version_version_staff_idx\` ON \`_compliance_log_v\` (\`version_staff_id\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_version_version_updated_at_idx\` ON \`_compliance_log_v\` (\`version_updated_at\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_version_version_created_at_idx\` ON \`_compliance_log_v\` (\`version_created_at\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_created_at_idx\` ON \`_compliance_log_v\` (\`created_at\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_updated_at_idx\` ON \`_compliance_log_v\` (\`updated_at\`);`)
    await db.run(sql`CREATE TABLE \`_compliance_log_v_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`_compliance_log_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_rels_order_idx\` ON \`_compliance_log_v_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_rels_parent_idx\` ON \`_compliance_log_v_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_rels_path_idx\` ON \`_compliance_log_v_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_rels_admins_id_idx\` ON \`_compliance_log_v_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`_compliance_log_v_rels_users_id_idx\` ON \`_compliance_log_v_rels\` (\`users_id\`);`)
    }
    if (!(await hasColumn(db, 'users', 'kyc_level'))) await db.run(sql.raw("ALTER TABLE `users` ADD `kyc_level` text DEFAULT 'standard';"))
    if (!(await hasColumn(db, 'users', 'kyc_reviewed_by_id'))) await db.run(sql.raw("ALTER TABLE `users` ADD `kyc_reviewed_by_id` integer REFERENCES admins(id);"))
    if (!(await hasColumn(db, 'users', 'kyc_reviewed_at'))) await db.run(sql.raw("ALTER TABLE `users` ADD `kyc_reviewed_at` text;"))
    await db.run(sql.raw('CREATE INDEX IF NOT EXISTS `users_kyc_reviewed_by_idx` ON `users` (`kyc_reviewed_by_id`);'))
    if (!(await hasColumn(db, '_users_v', 'version_kyc_level'))) await db.run(sql.raw("ALTER TABLE `_users_v` ADD `version_kyc_level` text DEFAULT 'standard';"))
    if (!(await hasColumn(db, '_users_v', 'version_kyc_reviewed_by_id'))) await db.run(sql.raw("ALTER TABLE `_users_v` ADD `version_kyc_reviewed_by_id` integer REFERENCES admins(id);"))
    if (!(await hasColumn(db, '_users_v', 'version_kyc_reviewed_at'))) await db.run(sql.raw("ALTER TABLE `_users_v` ADD `version_kyc_reviewed_at` text;"))
    await db.run(sql.raw('CREATE INDEX IF NOT EXISTS `_users_v_version_version_kyc_reviewed_by_idx` ON `_users_v` (`version_kyc_reviewed_by_id`);'))
    if (!(await hasColumn(db, 'payload_locked_documents_rels', 'sanctions_entries_id'))) await db.run(sql.raw("ALTER TABLE `payload_locked_documents_rels` ADD `sanctions_entries_id` integer REFERENCES sanctions_entries(id);"))
    if (!(await hasColumn(db, 'payload_locked_documents_rels', 'screening_hits_id'))) await db.run(sql.raw("ALTER TABLE `payload_locked_documents_rels` ADD `screening_hits_id` integer REFERENCES screening_hits(id);"))
    if (!(await hasColumn(db, 'payload_locked_documents_rels', 'compliance_log_id'))) await db.run(sql.raw("ALTER TABLE `payload_locked_documents_rels` ADD `compliance_log_id` integer REFERENCES compliance_log(id);"))
    await db.run(sql.raw('CREATE INDEX IF NOT EXISTS `payload_locked_documents_rels_sanctions_entries_id_idx` ON `payload_locked_documents_rels` (`sanctions_entries_id`);'))
    await db.run(sql.raw('CREATE INDEX IF NOT EXISTS `payload_locked_documents_rels_screening_hits_id_idx` ON `payload_locked_documents_rels` (`screening_hits_id`);'))
    await db.run(sql.raw('CREATE INDEX IF NOT EXISTS `payload_locked_documents_rels_compliance_log_id_idx` ON `payload_locked_documents_rels` (`compliance_log_id`);'))
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    for (const table of ['sanctions_entries', 'screening_hits', 'compliance_log']) {
      if (!(await tableExists(db, table))) continue
      const n = await db.all<{ n: number }>(sql.raw(`SELECT COUNT(*) AS n FROM \`${table}\`;`))
      if ((n[0]?.n ?? 0) > 0) throw new Error('Compliance records exist (sanctions list, screening matches or the compliance log). Roll forward with a fix instead of rolling back.')
    }
  })
}
