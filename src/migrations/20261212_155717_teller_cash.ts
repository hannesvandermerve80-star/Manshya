import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Branch and teller cash: teller drawers and teller transactions. The new general ledger accounts (1011 cash in teller
 * drawers, 1965 teller cash differences) are added by the chart set-up at start-up, like every chart account.
 *
 * Atomic and safe to retry in both directions. Rolling back is refused while any drawer or teller transaction exists:
 * they are the record behind postings on 1011 and 1965. Otherwise the rollback keeps the empty tables (the previous
 * release ignores them), which avoids rebuilding Payload's shared document-lock table.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT teller_cash;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT teller_cash;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT teller_cash;`); await db.run(sql`RELEASE SAVEPOINT teller_cash;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n > 0
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)
const created = ['teller_drawers', 'teller_drawers_rels', '_teller_drawers_v', '_teller_drawers_v_rels', 'teller_transactions', 'teller_transactions_rels', '_teller_transactions_v', '_teller_transactions_v_rels']

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    const present = await Promise.all(created.map(t => tableExists(db, t)))
    if (present.some(Boolean) && !present.every(Boolean)) throw new Error('The teller tables are partly present. Restore the database from backup before retrying.')
    if (!present.every(Boolean)) {
    await db.run(sql`CREATE TABLE \`teller_drawers\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`reference\` text NOT NULL,
    	\`teller_id\` integer NOT NULL,
    	\`branch\` text NOT NULL,
    	\`status\` text DEFAULT 'open' NOT NULL,
    	\`expected_cash\` numeric DEFAULT 0 NOT NULL,
    	\`counted_cash\` numeric,
    	\`difference\` numeric,
    	\`opened_at\` text,
    	\`close_requested_at\` text,
    	\`closed_at\` text,
    	\`closed_by_id\` integer,
    	\`note\` text,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`teller_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`closed_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE UNIQUE INDEX \`teller_drawers_reference_idx\` ON \`teller_drawers\` (\`reference\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_teller_idx\` ON \`teller_drawers\` (\`teller_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_status_idx\` ON \`teller_drawers\` (\`status\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_closed_by_idx\` ON \`teller_drawers\` (\`closed_by_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_updated_at_idx\` ON \`teller_drawers\` (\`updated_at\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_created_at_idx\` ON \`teller_drawers\` (\`created_at\`);`)
    await db.run(sql`CREATE TABLE \`teller_drawers_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`teller_drawers\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`teller_drawers_rels_order_idx\` ON \`teller_drawers_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_rels_parent_idx\` ON \`teller_drawers_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_rels_path_idx\` ON \`teller_drawers_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_rels_admins_id_idx\` ON \`teller_drawers_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_drawers_rels_users_id_idx\` ON \`teller_drawers_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`_teller_drawers_v\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`parent_id\` integer,
    	\`version_reference\` text NOT NULL,
    	\`version_teller_id\` integer NOT NULL,
    	\`version_branch\` text NOT NULL,
    	\`version_status\` text DEFAULT 'open' NOT NULL,
    	\`version_expected_cash\` numeric DEFAULT 0 NOT NULL,
    	\`version_counted_cash\` numeric,
    	\`version_difference\` numeric,
    	\`version_opened_at\` text,
    	\`version_close_requested_at\` text,
    	\`version_closed_at\` text,
    	\`version_closed_by_id\` integer,
    	\`version_note\` text,
    	\`version_updated_at\` text,
    	\`version_created_at\` text,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`teller_drawers\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_teller_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_closed_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_parent_idx\` ON \`_teller_drawers_v\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_version_version_reference_idx\` ON \`_teller_drawers_v\` (\`version_reference\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_version_version_teller_idx\` ON \`_teller_drawers_v\` (\`version_teller_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_version_version_status_idx\` ON \`_teller_drawers_v\` (\`version_status\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_version_version_closed_by_idx\` ON \`_teller_drawers_v\` (\`version_closed_by_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_version_version_updated_at_idx\` ON \`_teller_drawers_v\` (\`version_updated_at\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_version_version_created_at_idx\` ON \`_teller_drawers_v\` (\`version_created_at\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_created_at_idx\` ON \`_teller_drawers_v\` (\`created_at\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_updated_at_idx\` ON \`_teller_drawers_v\` (\`updated_at\`);`)
    await db.run(sql`CREATE TABLE \`_teller_drawers_v_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`_teller_drawers_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_rels_order_idx\` ON \`_teller_drawers_v_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_rels_parent_idx\` ON \`_teller_drawers_v_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_rels_path_idx\` ON \`_teller_drawers_v_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_rels_admins_id_idx\` ON \`_teller_drawers_v_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_drawers_v_rels_users_id_idx\` ON \`_teller_drawers_v_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`teller_transactions\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`reference\` text NOT NULL,
    	\`drawer_id\` integer NOT NULL,
    	\`teller_id\` integer NOT NULL,
    	\`kind\` text NOT NULL,
    	\`amount\` numeric NOT NULL,
    	\`account_id\` integer,
    	\`identity_checked\` text,
    	\`status\` text NOT NULL,
    	\`decided_by_id\` integer,
    	\`decided_at\` text,
    	\`ledger_reference\` text,
    	\`note\` text,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`drawer_id\`) REFERENCES \`teller_drawers\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`teller_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE UNIQUE INDEX \`teller_transactions_reference_idx\` ON \`teller_transactions\` (\`reference\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_drawer_idx\` ON \`teller_transactions\` (\`drawer_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_teller_idx\` ON \`teller_transactions\` (\`teller_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_account_idx\` ON \`teller_transactions\` (\`account_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_status_idx\` ON \`teller_transactions\` (\`status\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_decided_by_idx\` ON \`teller_transactions\` (\`decided_by_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_updated_at_idx\` ON \`teller_transactions\` (\`updated_at\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_created_at_idx\` ON \`teller_transactions\` (\`created_at\`);`)
    await db.run(sql`CREATE TABLE \`teller_transactions_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`teller_transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`teller_transactions_rels_order_idx\` ON \`teller_transactions_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_rels_parent_idx\` ON \`teller_transactions_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_rels_path_idx\` ON \`teller_transactions_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_rels_admins_id_idx\` ON \`teller_transactions_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`teller_transactions_rels_users_id_idx\` ON \`teller_transactions_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`_teller_transactions_v\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`parent_id\` integer,
    	\`version_reference\` text NOT NULL,
    	\`version_drawer_id\` integer NOT NULL,
    	\`version_teller_id\` integer NOT NULL,
    	\`version_kind\` text NOT NULL,
    	\`version_amount\` numeric NOT NULL,
    	\`version_account_id\` integer,
    	\`version_identity_checked\` text,
    	\`version_status\` text NOT NULL,
    	\`version_decided_by_id\` integer,
    	\`version_decided_at\` text,
    	\`version_ledger_reference\` text,
    	\`version_note\` text,
    	\`version_updated_at\` text,
    	\`version_created_at\` text,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`teller_transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_drawer_id\`) REFERENCES \`teller_drawers\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_teller_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_parent_idx\` ON \`_teller_transactions_v\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_reference_idx\` ON \`_teller_transactions_v\` (\`version_reference\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_drawer_idx\` ON \`_teller_transactions_v\` (\`version_drawer_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_teller_idx\` ON \`_teller_transactions_v\` (\`version_teller_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_account_idx\` ON \`_teller_transactions_v\` (\`version_account_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_status_idx\` ON \`_teller_transactions_v\` (\`version_status\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_decided_by_idx\` ON \`_teller_transactions_v\` (\`version_decided_by_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_updated_at_idx\` ON \`_teller_transactions_v\` (\`version_updated_at\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_version_version_created_at_idx\` ON \`_teller_transactions_v\` (\`version_created_at\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_created_at_idx\` ON \`_teller_transactions_v\` (\`created_at\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_updated_at_idx\` ON \`_teller_transactions_v\` (\`updated_at\`);`)
    await db.run(sql`CREATE TABLE \`_teller_transactions_v_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`_teller_transactions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_rels_order_idx\` ON \`_teller_transactions_v_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_rels_parent_idx\` ON \`_teller_transactions_v_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_rels_path_idx\` ON \`_teller_transactions_v_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_rels_admins_id_idx\` ON \`_teller_transactions_v_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`_teller_transactions_v_rels_users_id_idx\` ON \`_teller_transactions_v_rels\` (\`users_id\`);`)
    }
    if (!(await hasColumn(db, 'payload_locked_documents_rels', 'teller_drawers_id'))) await db.run(sql.raw("ALTER TABLE `payload_locked_documents_rels` ADD `teller_drawers_id` integer REFERENCES teller_drawers(id);"))
    if (!(await hasColumn(db, 'payload_locked_documents_rels', 'teller_transactions_id'))) await db.run(sql.raw("ALTER TABLE `payload_locked_documents_rels` ADD `teller_transactions_id` integer REFERENCES teller_transactions(id);"))
    await db.run(sql.raw('CREATE INDEX IF NOT EXISTS `payload_locked_documents_rels_teller_drawers_id_idx` ON `payload_locked_documents_rels` (`teller_drawers_id`);'))
    await db.run(sql.raw('CREATE INDEX IF NOT EXISTS `payload_locked_documents_rels_teller_transactions_id_idx` ON `payload_locked_documents_rels` (`teller_transactions_id`);'))
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    for (const table of ['teller_drawers', 'teller_transactions']) {
      if (!(await tableExists(db, table))) continue
      const n = await db.all<{ n: number }>(sql.raw(`SELECT COUNT(*) AS n FROM \`${table}\`;`))
      if ((n[0]?.n ?? 0) > 0) throw new Error('Teller drawers or teller transactions exist: they are the record behind cash in teller drawers (1011). Roll forward with a fix instead of rolling back.')
    }
  })
}
