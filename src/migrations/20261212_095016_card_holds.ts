import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

type Db = MigrateUpArgs['db']

/**
 * Run every statement of this migration as one write transaction. Payload transactions are off for SQLite in this
 * project, so the runner gives none: without this, a failure part-way would leave tables behind and block a retry.
 * BEGIN IMMEDIATE takes the write lock first, so checks made inside cannot be overtaken by another writer before the
 * changes; inside an existing transaction a savepoint is used instead.
 */
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT card_holds;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT card_holds;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT card_holds;`); await db.run(sql`RELEASE SAVEPOINT card_holds;`) }
    throw error
  }
}

const tableExists = async (db: Db, name: string) => (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n > 0
const created = ['holds', 'holds_rels', '_holds_v', '_holds_v_rels', 'card_transactions', 'card_transactions_rels', '_card_transactions_v', '_card_transactions_v_rels']

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
  // The schema commits before the runner records the migration. If that record was lost, a retry finds every table
  // already here: accept the completed schema instead of failing on CREATE TABLE. (A partial schema cannot exist: the
  // statements below commit together.)
  const present = await Promise.all(created.map(t => tableExists(db, t)))
  if (present.every(Boolean)) return
  if (present.some(Boolean)) throw new Error('The card tables are partly present. Restore the database from backup before retrying.')

  await db.run(sql`CREATE TABLE \`holds\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`amount\` numeric NOT NULL,
  	\`source\` text DEFAULT 'card' NOT NULL,
  	\`source_reference\` text,
  	\`status\` text DEFAULT 'active' NOT NULL,
  	\`expires_at\` text NOT NULL,
  	\`closed_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`holds_reference_idx\` ON \`holds\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`holds_account_idx\` ON \`holds\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`holds_owner_idx\` ON \`holds\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`holds_source_reference_idx\` ON \`holds\` (\`source_reference\`);`)
  await db.run(sql`CREATE INDEX \`holds_status_idx\` ON \`holds\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`holds_expires_at_idx\` ON \`holds\` (\`expires_at\`);`)
  await db.run(sql`CREATE INDEX \`holds_updated_at_idx\` ON \`holds\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`holds_created_at_idx\` ON \`holds\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`holds_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`holds\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`holds_rels_order_idx\` ON \`holds_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`holds_rels_parent_idx\` ON \`holds_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`holds_rels_path_idx\` ON \`holds_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`holds_rels_admins_id_idx\` ON \`holds_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`holds_rels_users_id_idx\` ON \`holds_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_holds_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_amount\` numeric NOT NULL,
  	\`version_source\` text DEFAULT 'card' NOT NULL,
  	\`version_source_reference\` text,
  	\`version_status\` text DEFAULT 'active' NOT NULL,
  	\`version_expires_at\` text NOT NULL,
  	\`version_closed_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`holds\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_holds_v_parent_idx\` ON \`_holds_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_reference_idx\` ON \`_holds_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_account_idx\` ON \`_holds_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_owner_idx\` ON \`_holds_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_source_reference_idx\` ON \`_holds_v\` (\`version_source_reference\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_status_idx\` ON \`_holds_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_expires_at_idx\` ON \`_holds_v\` (\`version_expires_at\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_updated_at_idx\` ON \`_holds_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_version_version_created_at_idx\` ON \`_holds_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_created_at_idx\` ON \`_holds_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_updated_at_idx\` ON \`_holds_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_holds_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_holds_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_holds_v_rels_order_idx\` ON \`_holds_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_rels_parent_idx\` ON \`_holds_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_rels_path_idx\` ON \`_holds_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_rels_admins_id_idx\` ON \`_holds_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_holds_v_rels_users_id_idx\` ON \`_holds_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`card_transactions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`network_reference\` text NOT NULL,
  	\`kind\` text NOT NULL,
  	\`card_id\` integer,
  	\`account_id\` integer,
  	\`owner_id\` integer,
  	\`amount\` numeric NOT NULL,
  	\`captured_amount\` numeric DEFAULT 0,
  	\`refunded_amount\` numeric DEFAULT 0,
  	\`currency\` text DEFAULT 'ZMW',
  	\`merchant_name\` text,
  	\`merchant_category\` text,
  	\`merchant_country\` text,
  	\`channel\` text,
  	\`status\` text NOT NULL,
  	\`decline_reason\` text,
  	\`hold_id\` integer,
  	\`original_reference\` text,
  	\`ledger_reference\` text,
  	\`adapter\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`card_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`hold_id\`) REFERENCES \`holds\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`card_transactions_network_reference_idx\` ON \`card_transactions\` (\`network_reference\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_card_idx\` ON \`card_transactions\` (\`card_id\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_account_idx\` ON \`card_transactions\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_owner_idx\` ON \`card_transactions\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_status_idx\` ON \`card_transactions\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_hold_idx\` ON \`card_transactions\` (\`hold_id\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_original_reference_idx\` ON \`card_transactions\` (\`original_reference\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_ledger_reference_idx\` ON \`card_transactions\` (\`ledger_reference\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_updated_at_idx\` ON \`card_transactions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_created_at_idx\` ON \`card_transactions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`card_transactions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`card_transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`card_transactions_rels_order_idx\` ON \`card_transactions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_rels_parent_idx\` ON \`card_transactions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_rels_path_idx\` ON \`card_transactions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_rels_admins_id_idx\` ON \`card_transactions_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`card_transactions_rels_users_id_idx\` ON \`card_transactions_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_card_transactions_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_network_reference\` text NOT NULL,
  	\`version_kind\` text NOT NULL,
  	\`version_card_id\` integer,
  	\`version_account_id\` integer,
  	\`version_owner_id\` integer,
  	\`version_amount\` numeric NOT NULL,
  	\`version_captured_amount\` numeric DEFAULT 0,
  	\`version_refunded_amount\` numeric DEFAULT 0,
  	\`version_currency\` text DEFAULT 'ZMW',
  	\`version_merchant_name\` text,
  	\`version_merchant_category\` text,
  	\`version_merchant_country\` text,
  	\`version_channel\` text,
  	\`version_status\` text NOT NULL,
  	\`version_decline_reason\` text,
  	\`version_hold_id\` integer,
  	\`version_original_reference\` text,
  	\`version_ledger_reference\` text,
  	\`version_adapter\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`card_transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_card_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_hold_id\`) REFERENCES \`holds\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_parent_idx\` ON \`_card_transactions_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_network_reference_idx\` ON \`_card_transactions_v\` (\`version_network_reference\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_card_idx\` ON \`_card_transactions_v\` (\`version_card_id\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_account_idx\` ON \`_card_transactions_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_owner_idx\` ON \`_card_transactions_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_status_idx\` ON \`_card_transactions_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_hold_idx\` ON \`_card_transactions_v\` (\`version_hold_id\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_original_reference_idx\` ON \`_card_transactions_v\` (\`version_original_reference\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_ledger_reference_idx\` ON \`_card_transactions_v\` (\`version_ledger_reference\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_updated_at_idx\` ON \`_card_transactions_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_version_version_created_at_idx\` ON \`_card_transactions_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_created_at_idx\` ON \`_card_transactions_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_updated_at_idx\` ON \`_card_transactions_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_card_transactions_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_card_transactions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_rels_order_idx\` ON \`_card_transactions_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_rels_parent_idx\` ON \`_card_transactions_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_rels_path_idx\` ON \`_card_transactions_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_rels_admins_id_idx\` ON \`_card_transactions_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_card_transactions_v_rels_users_id_idx\` ON \`_card_transactions_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`holds_id\` integer REFERENCES holds(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`card_transactions_id\` integer REFERENCES card_transactions(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_holds_id_idx\` ON \`payload_locked_documents_rels\` (\`holds_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_card_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`card_transactions_id\`);`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
  // Already rolled back (the runner removes its record after the schema is dropped, and that step can fail): nothing to do.
  if (!(await tableExists(db, 'holds')) && !(await tableExists(db, 'card_transactions'))) return
  // Checked inside the write transaction, so a card authorisation cannot commit between the check and the drops.
  // Holds, card transactions and card journals are financial records: never dropped while any exist.
  for (const table of ['holds', 'card_transactions']) {
    const rows = await db.all<{ n: number }>(sql.raw(`SELECT COUNT(*) AS n FROM \`${table}\`;`))
    if (Number(rows[0]?.n ?? 0) > 0) throw new Error(`Refusing to roll back: the ${table} table has ${rows[0].n} record(s). Roll forward with a fix instead.`)
  }
  const cardLines = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`journal_entries_lines\` WHERE \`code\` = '2400';`)
  if (Number(cardLines[0]?.n ?? 0) > 0) throw new Error('Refusing to roll back: journals post to card scheme settlement payable (2400). Roll forward with a fix instead.')
  // Remove the unused 2400 account this release added, so the earlier release finds exactly its own chart of accounts.
  await db.run(sql`DELETE FROM \`payload_locked_documents_rels\` WHERE \`gl_accounts_id\` IN (SELECT \`id\` FROM \`gl_accounts\` WHERE \`code\` = '2400');`)
  await db.run(sql`DELETE FROM \`_gl_accounts_v\` WHERE \`parent_id\` IN (SELECT \`id\` FROM \`gl_accounts\` WHERE \`code\` = '2400');`)
  await db.run(sql`DELETE FROM \`gl_accounts\` WHERE \`code\` = '2400';`)
  // First remove the locked-documents links (rebuild that table without the columns), so the drops cannot hit a
  // foreign key. The foreign_keys pragma is not relied on: SQLite ignores it inside a transaction.
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`media_id\` integer,
  	\`folders_id\` integer,
  	\`tags_id\` integer,
  	\`users_id\` integer,
  	\`applications_id\` integer,
  	\`application_documents_id\` integer,
  	\`support_requests_id\` integer,
  	\`otp_challenges_id\` integer,
  	\`accounts_id\` integer,
  	\`transactions_id\` integer,
  	\`deposits_id\` integer,
  	\`commitment_fees_id\` integer,
  	\`withdrawal_requests_id\` integer,
  	\`notifications_id\` integer,
  	\`beneficiaries_id\` integer,
  	\`bill_payments_id\` integer,
  	\`cards_id\` integer,
  	\`cash_out_codes_id\` integer,
  	\`atms_id\` integer,
  	\`atm_transactions_id\` integer,
  	\`atm_sessions_id\` integer,
  	\`atm_cash_events_id\` integer,
  	\`leaders_id\` integer,
  	\`whatsapp_sessions_id\` integer,
  	\`push_subscriptions_id\` integer,
  	\`vacancies_id\` integer,
  	\`job_applications_id\` integer,
  	\`job_application_documents_id\` integer,
  	\`careers_audit_id\` integer,
  	\`adjustments_id\` integer,
  	\`risk_flags_id\` integer,
  	\`scheduled_transfers_id\` integer,
  	\`loan_applications_id\` integer,
  	\`gl_accounts_id\` integer,
  	\`journal_entries_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`folders_id\`) REFERENCES \`folders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tags_id\`) REFERENCES \`tags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`applications_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`application_documents_id\`) REFERENCES \`application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`support_requests_id\`) REFERENCES \`support_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`otp_challenges_id\`) REFERENCES \`otp_challenges\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`accounts_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`transactions_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`deposits_id\`) REFERENCES \`deposits\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`commitment_fees_id\`) REFERENCES \`commitment_fees\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`withdrawal_requests_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`notifications_id\`) REFERENCES \`notifications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`beneficiaries_id\`) REFERENCES \`beneficiaries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`bill_payments_id\`) REFERENCES \`bill_payments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`cards_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`cash_out_codes_id\`) REFERENCES \`cash_out_codes\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atms_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atm_transactions_id\`) REFERENCES \`atm_transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atm_sessions_id\`) REFERENCES \`atm_sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atm_cash_events_id\`) REFERENCES \`atm_cash_events\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`leaders_id\`) REFERENCES \`leaders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`whatsapp_sessions_id\`) REFERENCES \`whatsapp_sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`push_subscriptions_id\`) REFERENCES \`push_subscriptions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`vacancies_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_applications_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_application_documents_id\`) REFERENCES \`job_application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`careers_audit_id\`) REFERENCES \`careers_audit\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`adjustments_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`risk_flags_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`scheduled_transfers_id\`) REFERENCES \`scheduled_transfers\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`loan_applications_id\`) REFERENCES \`loan_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`gl_accounts_id\`) REFERENCES \`gl_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`journal_entries_id\`) REFERENCES \`journal_entries\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "gl_accounts_id", "journal_entries_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "gl_accounts_id", "journal_entries_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_admins_id_idx\` ON \`payload_locked_documents_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_media_id_idx\` ON \`payload_locked_documents_rels\` (\`media_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_folders_id_idx\` ON \`payload_locked_documents_rels\` (\`folders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_tags_id_idx\` ON \`payload_locked_documents_rels\` (\`tags_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_application_documents_id_idx\` ON \`payload_locked_documents_rels\` (\`application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_support_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`support_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_otp_challenges_id_idx\` ON \`payload_locked_documents_rels\` (\`otp_challenges_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_deposits_id_idx\` ON \`payload_locked_documents_rels\` (\`deposits_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_commitment_fees_id_idx\` ON \`payload_locked_documents_rels\` (\`commitment_fees_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_withdrawal_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`withdrawal_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_notifications_id_idx\` ON \`payload_locked_documents_rels\` (\`notifications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_beneficiaries_id_idx\` ON \`payload_locked_documents_rels\` (\`beneficiaries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_bill_payments_id_idx\` ON \`payload_locked_documents_rels\` (\`bill_payments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cards_id_idx\` ON \`payload_locked_documents_rels\` (\`cards_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cash_out_codes_id_idx\` ON \`payload_locked_documents_rels\` (\`cash_out_codes_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atms_id_idx\` ON \`payload_locked_documents_rels\` (\`atms_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_sessions_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_sessions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_cash_events_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_cash_events_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_leaders_id_idx\` ON \`payload_locked_documents_rels\` (\`leaders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_whatsapp_sessions_id_idx\` ON \`payload_locked_documents_rels\` (\`whatsapp_sessions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_push_subscriptions_id_idx\` ON \`payload_locked_documents_rels\` (\`push_subscriptions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_vacancies_id_idx\` ON \`payload_locked_documents_rels\` (\`vacancies_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`job_applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_application_documents__idx\` ON \`payload_locked_documents_rels\` (\`job_application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_careers_audit_id_idx\` ON \`payload_locked_documents_rels\` (\`careers_audit_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_adjustments_id_idx\` ON \`payload_locked_documents_rels\` (\`adjustments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_risk_flags_id_idx\` ON \`payload_locked_documents_rels\` (\`risk_flags_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_scheduled_transfers_id_idx\` ON \`payload_locked_documents_rels\` (\`scheduled_transfers_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_loan_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`loan_applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_gl_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`gl_accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_journal_entries_id_idx\` ON \`payload_locked_documents_rels\` (\`journal_entries_id\`);`)
  // Then the tables, children first: card transactions refer to holds.
  for (const table of ['card_transactions_rels', '_card_transactions_v_rels', '_card_transactions_v', 'card_transactions', 'holds_rels', '_holds_v_rels', '_holds_v', 'holds']) {
    await db.run(sql.raw(`DROP TABLE \`${table}\`;`))
  }
  })
}
