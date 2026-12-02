import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`whatsapp_sessions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`phone\` text NOT NULL,
  	\`step\` text DEFAULT 'start' NOT NULL,
  	\`data\` text,
  	\`user_id\` integer,
  	\`application_id\` integer,
  	\`processed_ids\` text,
  	\`claim_token_hash\` text,
  	\`claim_expires_at\` text,
  	\`opted_out\` integer DEFAULT false,
  	\`consent_at\` text,
  	\`last_message_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`application_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`whatsapp_sessions_phone_idx\` ON \`whatsapp_sessions\` (\`phone\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_user_idx\` ON \`whatsapp_sessions\` (\`user_id\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_application_idx\` ON \`whatsapp_sessions\` (\`application_id\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_claim_token_hash_idx\` ON \`whatsapp_sessions\` (\`claim_token_hash\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_last_message_at_idx\` ON \`whatsapp_sessions\` (\`last_message_at\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_updated_at_idx\` ON \`whatsapp_sessions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_created_at_idx\` ON \`whatsapp_sessions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`whatsapp_sessions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`whatsapp_sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_rels_order_idx\` ON \`whatsapp_sessions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_rels_parent_idx\` ON \`whatsapp_sessions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_rels_path_idx\` ON \`whatsapp_sessions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_rels_admins_id_idx\` ON \`whatsapp_sessions_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`whatsapp_sessions_rels_users_id_idx\` ON \`whatsapp_sessions_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_whatsapp_sessions_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_phone\` text NOT NULL,
  	\`version_step\` text DEFAULT 'start' NOT NULL,
  	\`version_data\` text,
  	\`version_user_id\` integer,
  	\`version_application_id\` integer,
  	\`version_processed_ids\` text,
  	\`version_claim_token_hash\` text,
  	\`version_claim_expires_at\` text,
  	\`version_opted_out\` integer DEFAULT false,
  	\`version_consent_at\` text,
  	\`version_last_message_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`whatsapp_sessions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_application_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_parent_idx\` ON \`_whatsapp_sessions_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_version_version_phone_idx\` ON \`_whatsapp_sessions_v\` (\`version_phone\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_version_version_user_idx\` ON \`_whatsapp_sessions_v\` (\`version_user_id\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_version_version_application_idx\` ON \`_whatsapp_sessions_v\` (\`version_application_id\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_version_version_claim_token_hash_idx\` ON \`_whatsapp_sessions_v\` (\`version_claim_token_hash\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_version_version_last_message_at_idx\` ON \`_whatsapp_sessions_v\` (\`version_last_message_at\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_version_version_updated_at_idx\` ON \`_whatsapp_sessions_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_version_version_created_at_idx\` ON \`_whatsapp_sessions_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_created_at_idx\` ON \`_whatsapp_sessions_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_updated_at_idx\` ON \`_whatsapp_sessions_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_whatsapp_sessions_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_whatsapp_sessions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_rels_order_idx\` ON \`_whatsapp_sessions_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_rels_parent_idx\` ON \`_whatsapp_sessions_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_rels_path_idx\` ON \`_whatsapp_sessions_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_rels_admins_id_idx\` ON \`_whatsapp_sessions_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_whatsapp_sessions_v_rels_users_id_idx\` ON \`_whatsapp_sessions_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`channel\` text DEFAULT 'web';`)
  await db.run(sql`CREATE INDEX \`applications_channel_idx\` ON \`applications\` (\`channel\`);`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_channel\` text DEFAULT 'web';`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_channel_idx\` ON \`_applications_v\` (\`version_channel\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`whatsapp_sessions_id\` integer REFERENCES whatsapp_sessions(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_whatsapp_sessions_id_idx\` ON \`payload_locked_documents_rels\` (\`whatsapp_sessions_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`whatsapp_sessions\`;`)
  await db.run(sql`DROP TABLE \`whatsapp_sessions_rels\`;`)
  await db.run(sql`DROP TABLE \`_whatsapp_sessions_v\`;`)
  await db.run(sql`DROP TABLE \`_whatsapp_sessions_v_rels\`;`)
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
  	\`leaders_id\` integer,
  	\`vacancies_id\` integer,
  	\`job_applications_id\` integer,
  	\`job_application_documents_id\` integer,
  	\`careers_audit_id\` integer,
  	\`adjustments_id\` integer,
  	\`risk_flags_id\` integer,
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
  	FOREIGN KEY (\`leaders_id\`) REFERENCES \`leaders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`vacancies_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_applications_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_application_documents_id\`) REFERENCES \`job_application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`careers_audit_id\`) REFERENCES \`careers_audit\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`adjustments_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`risk_flags_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_leaders_id_idx\` ON \`payload_locked_documents_rels\` (\`leaders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_vacancies_id_idx\` ON \`payload_locked_documents_rels\` (\`vacancies_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`job_applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_application_documents__idx\` ON \`payload_locked_documents_rels\` (\`job_application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_careers_audit_id_idx\` ON \`payload_locked_documents_rels\` (\`careers_audit_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_adjustments_id_idx\` ON \`payload_locked_documents_rels\` (\`adjustments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_risk_flags_id_idx\` ON \`payload_locked_documents_rels\` (\`risk_flags_id\`);`)
  await db.run(sql`DROP INDEX \`applications_channel_idx\`;`)
  await db.run(sql`ALTER TABLE \`applications\` DROP COLUMN \`channel\`;`)
  await db.run(sql`DROP INDEX \`_applications_v_version_version_channel_idx\`;`)
  await db.run(sql`ALTER TABLE \`_applications_v\` DROP COLUMN \`version_channel\`;`)
}
