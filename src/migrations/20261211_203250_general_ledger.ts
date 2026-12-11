import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`gl_accounts\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`code\` text NOT NULL,
  	\`name\` text NOT NULL,
  	\`type\` text NOT NULL,
  	\`description\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`gl_accounts_code_idx\` ON \`gl_accounts\` (\`code\`);`)
  await db.run(sql`CREATE INDEX \`gl_accounts_updated_at_idx\` ON \`gl_accounts\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`gl_accounts_created_at_idx\` ON \`gl_accounts\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`gl_accounts_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`gl_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`gl_accounts_rels_order_idx\` ON \`gl_accounts_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`gl_accounts_rels_parent_idx\` ON \`gl_accounts_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`gl_accounts_rels_path_idx\` ON \`gl_accounts_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`gl_accounts_rels_admins_id_idx\` ON \`gl_accounts_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`gl_accounts_rels_users_id_idx\` ON \`gl_accounts_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_gl_accounts_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_code\` text NOT NULL,
  	\`version_name\` text NOT NULL,
  	\`version_type\` text NOT NULL,
  	\`version_description\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`gl_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_parent_idx\` ON \`_gl_accounts_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_version_version_code_idx\` ON \`_gl_accounts_v\` (\`version_code\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_version_version_updated_at_idx\` ON \`_gl_accounts_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_version_version_created_at_idx\` ON \`_gl_accounts_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_created_at_idx\` ON \`_gl_accounts_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_updated_at_idx\` ON \`_gl_accounts_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_gl_accounts_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_gl_accounts_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_rels_order_idx\` ON \`_gl_accounts_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_rels_parent_idx\` ON \`_gl_accounts_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_rels_path_idx\` ON \`_gl_accounts_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_rels_admins_id_idx\` ON \`_gl_accounts_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_gl_accounts_v_rels_users_id_idx\` ON \`_gl_accounts_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`journal_entries_lines\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`code\` text NOT NULL,
  	\`debit\` numeric DEFAULT 0,
  	\`credit\` numeric DEFAULT 0,
  	\`customer_account_id\` integer,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`gl_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`customer_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`journal_entries\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`journal_entries_lines_order_idx\` ON \`journal_entries_lines\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_lines_parent_id_idx\` ON \`journal_entries_lines\` (\`_parent_id\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_lines_account_idx\` ON \`journal_entries_lines\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_lines_code_idx\` ON \`journal_entries_lines\` (\`code\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_lines_customer_account_idx\` ON \`journal_entries_lines\` (\`customer_account_id\`);`)
  await db.run(sql`CREATE TABLE \`journal_entries\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text NOT NULL,
  	\`group_id\` text,
  	\`source\` text NOT NULL,
  	\`narrative\` text,
  	\`transaction_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`journal_entries_reference_idx\` ON \`journal_entries\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_group_id_idx\` ON \`journal_entries\` (\`group_id\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_source_idx\` ON \`journal_entries\` (\`source\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_transaction_idx\` ON \`journal_entries\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_updated_at_idx\` ON \`journal_entries\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_created_at_idx\` ON \`journal_entries\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`journal_entries_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`journal_entries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`journal_entries_rels_order_idx\` ON \`journal_entries_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_rels_parent_idx\` ON \`journal_entries_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_rels_path_idx\` ON \`journal_entries_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_rels_admins_id_idx\` ON \`journal_entries_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`journal_entries_rels_users_id_idx\` ON \`journal_entries_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_journal_entries_v_version_lines\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`code\` text NOT NULL,
  	\`debit\` numeric DEFAULT 0,
  	\`credit\` numeric DEFAULT 0,
  	\`customer_account_id\` integer,
  	\`_uuid\` text,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`gl_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`customer_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_journal_entries_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_lines_order_idx\` ON \`_journal_entries_v_version_lines\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_lines_parent_id_idx\` ON \`_journal_entries_v_version_lines\` (\`_parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_lines_account_idx\` ON \`_journal_entries_v_version_lines\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_lines_code_idx\` ON \`_journal_entries_v_version_lines\` (\`code\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_lines_customer_account_idx\` ON \`_journal_entries_v_version_lines\` (\`customer_account_id\`);`)
  await db.run(sql`CREATE TABLE \`_journal_entries_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text NOT NULL,
  	\`version_group_id\` text,
  	\`version_source\` text NOT NULL,
  	\`version_narrative\` text,
  	\`version_transaction_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`journal_entries\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_parent_idx\` ON \`_journal_entries_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_version_reference_idx\` ON \`_journal_entries_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_version_group_id_idx\` ON \`_journal_entries_v\` (\`version_group_id\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_version_source_idx\` ON \`_journal_entries_v\` (\`version_source\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_version_transaction_idx\` ON \`_journal_entries_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_version_updated_at_idx\` ON \`_journal_entries_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_version_created_at_idx\` ON \`_journal_entries_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_created_at_idx\` ON \`_journal_entries_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_updated_at_idx\` ON \`_journal_entries_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_journal_entries_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_journal_entries_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_rels_order_idx\` ON \`_journal_entries_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_rels_parent_idx\` ON \`_journal_entries_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_rels_path_idx\` ON \`_journal_entries_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_rels_admins_id_idx\` ON \`_journal_entries_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_rels_users_id_idx\` ON \`_journal_entries_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`gl_accounts_id\` integer REFERENCES gl_accounts(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`journal_entries_id\` integer REFERENCES journal_entries(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_gl_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`gl_accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_journal_entries_id_idx\` ON \`payload_locked_documents_rels\` (\`journal_entries_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  // Children first: journal lines reference the chart of accounts with NOT NULL keys, so the chart is dropped last.
  await db.run(sql`DROP TABLE \`journal_entries_rels\`;`)
  await db.run(sql`DROP TABLE \`journal_entries_lines\`;`)
  await db.run(sql`DROP TABLE \`journal_entries\`;`)
  await db.run(sql`DROP TABLE \`_journal_entries_v_rels\`;`)
  await db.run(sql`DROP TABLE \`_journal_entries_v_version_lines\`;`)
  await db.run(sql`DROP TABLE \`_journal_entries_v\`;`)
  await db.run(sql`DROP TABLE \`gl_accounts_rels\`;`)
  await db.run(sql`DROP TABLE \`_gl_accounts_v_rels\`;`)
  await db.run(sql`DROP TABLE \`_gl_accounts_v\`;`)
  await db.run(sql`DROP TABLE \`gl_accounts\`;`)
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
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
  	FOREIGN KEY (\`loan_applications_id\`) REFERENCES \`loan_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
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
}
