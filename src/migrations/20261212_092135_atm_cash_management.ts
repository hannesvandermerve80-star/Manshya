import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

type Db = MigrateUpArgs['db']

/**
 * Run every statement of this migration as one unit. Payload transactions are off for SQLite in this project, so the
 * runner gives no transaction: without this, a failure part-way would leave tables behind and block a retry. A
 * savepoint opens a transaction when none is open, and nests inside one when it is.
 */
async function atomically(db: Db, statements: () => Promise<void>) {
  await db.run(sql`SAVEPOINT atm_cash_management;`)
  try {
    await statements()
    await db.run(sql`RELEASE SAVEPOINT atm_cash_management;`)
  } catch (error) {
    await db.run(sql`ROLLBACK TO SAVEPOINT atm_cash_management;`)
    await db.run(sql`RELEASE SAVEPOINT atm_cash_management;`)
    throw error
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
  await db.run(sql`CREATE TABLE \`atm_cash_events\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text,
  	\`atm_id\` integer NOT NULL,
  	\`kind\` text NOT NULL,
  	\`notes_notes20\` numeric DEFAULT 0,
  	\`notes_notes50\` numeric DEFAULT 0,
  	\`notes_notes100\` numeric DEFAULT 0,
  	\`reason\` text NOT NULL,
  	\`status\` text DEFAULT 'pending',
  	\`decision_note\` text,
  	\`requested_by_id\` integer,
  	\`decided_by_id\` integer,
  	\`decided_at\` text,
  	\`before_notes20\` numeric,
  	\`before_notes50\` numeric,
  	\`before_notes100\` numeric,
  	\`after_notes20\` numeric,
  	\`after_notes50\` numeric,
  	\`after_notes100\` numeric,
  	\`cash_revision\` numeric,
  	\`difference_ngwee\` numeric,
  	\`journal_reference\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`atm_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`requested_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`atm_cash_events_reference_idx\` ON \`atm_cash_events\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_atm_idx\` ON \`atm_cash_events\` (\`atm_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_status_idx\` ON \`atm_cash_events\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_requested_by_idx\` ON \`atm_cash_events\` (\`requested_by_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_decided_by_idx\` ON \`atm_cash_events\` (\`decided_by_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_journal_reference_idx\` ON \`atm_cash_events\` (\`journal_reference\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_updated_at_idx\` ON \`atm_cash_events\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_created_at_idx\` ON \`atm_cash_events\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`atm_cash_events_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_cash_events\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atm_cash_events_rels_order_idx\` ON \`atm_cash_events_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_rels_parent_idx\` ON \`atm_cash_events_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_rels_path_idx\` ON \`atm_cash_events_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_rels_admins_id_idx\` ON \`atm_cash_events_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_rels_users_id_idx\` ON \`atm_cash_events_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_atm_cash_events_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text,
  	\`version_atm_id\` integer NOT NULL,
  	\`version_kind\` text NOT NULL,
  	\`version_notes_notes20\` numeric DEFAULT 0,
  	\`version_notes_notes50\` numeric DEFAULT 0,
  	\`version_notes_notes100\` numeric DEFAULT 0,
  	\`version_reason\` text NOT NULL,
  	\`version_status\` text DEFAULT 'pending',
  	\`version_decision_note\` text,
  	\`version_requested_by_id\` integer,
  	\`version_decided_by_id\` integer,
  	\`version_decided_at\` text,
  	\`version_before_notes20\` numeric,
  	\`version_before_notes50\` numeric,
  	\`version_before_notes100\` numeric,
  	\`version_after_notes20\` numeric,
  	\`version_after_notes50\` numeric,
  	\`version_after_notes100\` numeric,
  	\`version_cash_revision\` numeric,
  	\`version_difference_ngwee\` numeric,
  	\`version_journal_reference\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_cash_events\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_atm_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_requested_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_parent_idx\` ON \`_atm_cash_events_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_reference_idx\` ON \`_atm_cash_events_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_atm_idx\` ON \`_atm_cash_events_v\` (\`version_atm_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_status_idx\` ON \`_atm_cash_events_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_requested_by_idx\` ON \`_atm_cash_events_v\` (\`version_requested_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_decided_by_idx\` ON \`_atm_cash_events_v\` (\`version_decided_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_journal_reference_idx\` ON \`_atm_cash_events_v\` (\`version_journal_reference\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_updated_at_idx\` ON \`_atm_cash_events_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_version_created_at_idx\` ON \`_atm_cash_events_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_created_at_idx\` ON \`_atm_cash_events_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_updated_at_idx\` ON \`_atm_cash_events_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_atm_cash_events_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_atm_cash_events_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_rels_order_idx\` ON \`_atm_cash_events_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_rels_parent_idx\` ON \`_atm_cash_events_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_rels_path_idx\` ON \`_atm_cash_events_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_rels_admins_id_idx\` ON \`_atm_cash_events_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_rels_users_id_idx\` ON \`_atm_cash_events_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_revision\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_revision\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`atm_cash_events_id\` integer REFERENCES atm_cash_events(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_cash_events_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_cash_events_id\`);`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Cash events are audit records (who recorded and approved each cash movement, and the cassettes before and after).
  // Their journals stay on the ledger, so dropping the events would leave journals without their approvals.
  const rows = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`atm_cash_events\`;`)
  if (Number(rows[0]?.n ?? 0) > 0) throw new Error(`Refusing to roll back: ${rows[0].n} ATM cash event(s) would be lost. Export and archive them with their journal references first.`)
  // Once the ATM cash release has started on this database, cassettes and 1020 move together. An earlier release
  // would move cassettes alone, and the kept opening marker would stop a later upgrade from re-establishing that.
  const opened = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`journal_entries\` WHERE \`reference\` = 'ATM-CASH-CUTOVER';`)
  if (Number(opened[0]?.n ?? 0) > 0) throw new Error('Refusing to roll back: ATM cash is already on the general ledger (ATM-CASH-CUTOVER). An earlier release would let cassette notes drift from account 1020. Roll forward with a fix instead.')
  await atomically(db, async () => {
  // First remove the locked-documents link to atm_cash_events (rebuild that table without the column), so the drops
  // below cannot hit a foreign key. The foreign_keys pragma is not relied on: SQLite ignores it inside a transaction.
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
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "gl_accounts_id", "journal_entries_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "gl_accounts_id", "journal_entries_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_revision\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_revision\`;`)
  // Then the event tables, children first. Journals already booked by ATM cash events stay: the ledger is immutable.
  await db.run(sql`DROP TABLE \`atm_cash_events_rels\`;`)
  await db.run(sql`DROP TABLE \`_atm_cash_events_v_rels\`;`)
  await db.run(sql`DROP TABLE \`_atm_cash_events_v\`;`)
  await db.run(sql`DROP TABLE \`atm_cash_events\`;`)
  })
}
