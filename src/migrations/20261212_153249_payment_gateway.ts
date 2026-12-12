import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Payment gateway: the gateway_messages tables (EFT and mobile-money provider messages) and payout_status on
 * withdrawal requests.
 *
 * Atomic and safe to retry in both directions. Rolling back is refused while any gateway message exists: those messages
 * are the audit record of money received and payouts returned, and the ledger postings and suspense journals they made
 * stay. Otherwise the rollback drops only the payout_status columns; the empty gateway tables are kept (the previous
 * release ignores them), which avoids rebuilding Payload's shared document-lock table.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT payment_gateway;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT payment_gateway;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT payment_gateway;`); await db.run(sql`RELEASE SAVEPOINT payment_gateway;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n > 0
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)
const created = ['gateway_messages', 'gateway_messages_rels', '_gateway_messages_v', '_gateway_messages_v_rels']

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    const present = await Promise.all(created.map(t => tableExists(db, t)))
    if (present.some(Boolean) && !present.every(Boolean)) throw new Error('The gateway tables are partly present. Restore the database from backup before retrying.')
    if (!present.every(Boolean)) {
    await db.run(sql`CREATE TABLE \`gateway_messages\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`reference\` text NOT NULL,
    	\`rail\` text NOT NULL,
    	\`kind\` text NOT NULL,
    	\`provider_reference\` text NOT NULL,
    	\`fingerprint\` text NOT NULL,
    	\`status\` text NOT NULL,
    	\`amount\` numeric NOT NULL,
    	\`account_number\` text,
    	\`account_id\` integer,
    	\`payer_name\` text,
    	\`narrative\` text,
    	\`withdrawal_id\` integer,
    	\`transaction_id\` integer,
    	\`journal_reference\` text,
    	\`detail\` text,
    	\`adapter\` text,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`withdrawal_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE UNIQUE INDEX \`gateway_messages_reference_idx\` ON \`gateway_messages\` (\`reference\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_rail_idx\` ON \`gateway_messages\` (\`rail\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_status_idx\` ON \`gateway_messages\` (\`status\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_account_idx\` ON \`gateway_messages\` (\`account_id\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_withdrawal_idx\` ON \`gateway_messages\` (\`withdrawal_id\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_transaction_idx\` ON \`gateway_messages\` (\`transaction_id\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_updated_at_idx\` ON \`gateway_messages\` (\`updated_at\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_created_at_idx\` ON \`gateway_messages\` (\`created_at\`);`)
    await db.run(sql`CREATE TABLE \`gateway_messages_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`gateway_messages\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`gateway_messages_rels_order_idx\` ON \`gateway_messages_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_rels_parent_idx\` ON \`gateway_messages_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_rels_path_idx\` ON \`gateway_messages_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_rels_admins_id_idx\` ON \`gateway_messages_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`gateway_messages_rels_users_id_idx\` ON \`gateway_messages_rels\` (\`users_id\`);`)
    await db.run(sql`CREATE TABLE \`_gateway_messages_v\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`parent_id\` integer,
    	\`version_reference\` text NOT NULL,
    	\`version_rail\` text NOT NULL,
    	\`version_kind\` text NOT NULL,
    	\`version_provider_reference\` text NOT NULL,
    	\`version_fingerprint\` text NOT NULL,
    	\`version_status\` text NOT NULL,
    	\`version_amount\` numeric NOT NULL,
    	\`version_account_number\` text,
    	\`version_account_id\` integer,
    	\`version_payer_name\` text,
    	\`version_narrative\` text,
    	\`version_withdrawal_id\` integer,
    	\`version_transaction_id\` integer,
    	\`version_journal_reference\` text,
    	\`version_detail\` text,
    	\`version_adapter\` text,
    	\`version_updated_at\` text,
    	\`version_created_at\` text,
    	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`gateway_messages\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_withdrawal_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE set null,
    	FOREIGN KEY (\`version_transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
    );
    `)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_parent_idx\` ON \`_gateway_messages_v\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_reference_idx\` ON \`_gateway_messages_v\` (\`version_reference\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_rail_idx\` ON \`_gateway_messages_v\` (\`version_rail\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_status_idx\` ON \`_gateway_messages_v\` (\`version_status\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_account_idx\` ON \`_gateway_messages_v\` (\`version_account_id\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_withdrawal_idx\` ON \`_gateway_messages_v\` (\`version_withdrawal_id\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_transaction_idx\` ON \`_gateway_messages_v\` (\`version_transaction_id\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_updated_at_idx\` ON \`_gateway_messages_v\` (\`version_updated_at\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_version_version_created_at_idx\` ON \`_gateway_messages_v\` (\`version_created_at\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_created_at_idx\` ON \`_gateway_messages_v\` (\`created_at\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_updated_at_idx\` ON \`_gateway_messages_v\` (\`updated_at\`);`)
    await db.run(sql`CREATE TABLE \`_gateway_messages_v_rels\` (
    	\`id\` integer PRIMARY KEY NOT NULL,
    	\`order\` integer,
    	\`parent_id\` integer NOT NULL,
    	\`path\` text NOT NULL,
    	\`admins_id\` integer,
    	\`users_id\` integer,
    	FOREIGN KEY (\`parent_id\`) REFERENCES \`_gateway_messages_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
    );
    `)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_rels_order_idx\` ON \`_gateway_messages_v_rels\` (\`order\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_rels_parent_idx\` ON \`_gateway_messages_v_rels\` (\`parent_id\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_rels_path_idx\` ON \`_gateway_messages_v_rels\` (\`path\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_rels_admins_id_idx\` ON \`_gateway_messages_v_rels\` (\`admins_id\`);`)
    await db.run(sql`CREATE INDEX \`_gateway_messages_v_rels_users_id_idx\` ON \`_gateway_messages_v_rels\` (\`users_id\`);`)
    }
    if (!(await hasColumn(db, 'withdrawal_requests', 'payout_status'))) await db.run(sql`ALTER TABLE \`withdrawal_requests\` ADD \`payout_status\` text;`)
    if (!(await hasColumn(db, '_withdrawal_requests_v', 'version_payout_status'))) await db.run(sql`ALTER TABLE \`_withdrawal_requests_v\` ADD \`version_payout_status\` text;`)
    if (!(await hasColumn(db, 'payload_locked_documents_rels', 'gateway_messages_id'))) await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`gateway_messages_id\` integer REFERENCES gateway_messages(id);`)
    await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_gateway_messages_id_idx\` ON \`payload_locked_documents_rels\` (\`gateway_messages_id\`);`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    if (await tableExists(db, 'gateway_messages')) {
      const n = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM gateway_messages;`)
      if ((n[0]?.n ?? 0) > 0) throw new Error('Gateway messages exist: they record money received and payouts returned. Roll forward with a fix instead of rolling back.')
    }
    if (await hasColumn(db, 'withdrawal_requests', 'payout_status')) await db.run(sql`ALTER TABLE \`withdrawal_requests\` DROP COLUMN \`payout_status\`;`)
    if (await hasColumn(db, '_withdrawal_requests_v', 'version_payout_status')) await db.run(sql`ALTER TABLE \`_withdrawal_requests_v\` DROP COLUMN \`version_payout_status\`;`)
  })
}
