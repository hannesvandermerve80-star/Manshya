import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`push_subscriptions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`endpoint\` text NOT NULL,
  	\`p256dh\` text NOT NULL,
  	\`auth\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`push_subscriptions_owner_idx\` ON \`push_subscriptions\` (\`owner_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`push_subscriptions_endpoint_idx\` ON \`push_subscriptions\` (\`endpoint\`);`)
  await db.run(sql`CREATE INDEX \`push_subscriptions_updated_at_idx\` ON \`push_subscriptions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`push_subscriptions_created_at_idx\` ON \`push_subscriptions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`push_subscriptions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`push_subscriptions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`push_subscriptions_rels_order_idx\` ON \`push_subscriptions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`push_subscriptions_rels_parent_idx\` ON \`push_subscriptions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`push_subscriptions_rels_path_idx\` ON \`push_subscriptions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`push_subscriptions_rels_admins_id_idx\` ON \`push_subscriptions_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`push_subscriptions_rels_users_id_idx\` ON \`push_subscriptions_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_push_subscriptions_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_endpoint\` text NOT NULL,
  	\`version_p256dh\` text NOT NULL,
  	\`version_auth\` text NOT NULL,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`push_subscriptions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_parent_idx\` ON \`_push_subscriptions_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_version_version_owner_idx\` ON \`_push_subscriptions_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_version_version_endpoint_idx\` ON \`_push_subscriptions_v\` (\`version_endpoint\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_version_version_updated_at_idx\` ON \`_push_subscriptions_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_version_version_created_at_idx\` ON \`_push_subscriptions_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_created_at_idx\` ON \`_push_subscriptions_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_updated_at_idx\` ON \`_push_subscriptions_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_push_subscriptions_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_push_subscriptions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_rels_order_idx\` ON \`_push_subscriptions_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_rels_parent_idx\` ON \`_push_subscriptions_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_rels_path_idx\` ON \`_push_subscriptions_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_rels_admins_id_idx\` ON \`_push_subscriptions_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_push_subscriptions_v_rels_users_id_idx\` ON \`_push_subscriptions_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`app_pin_hash\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`app_pin_fails\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`passkeys\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`push_enabled\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_app_pin_hash\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_app_pin_fails\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_passkeys\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_push_enabled\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`push_subscriptions_id\` integer REFERENCES push_subscriptions(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_push_subscriptions_id_idx\` ON \`payload_locked_documents_rels\` (\`push_subscriptions_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`push_subscriptions\`;`)
  await db.run(sql`DROP TABLE \`push_subscriptions_rels\`;`)
  await db.run(sql`DROP TABLE \`_push_subscriptions_v\`;`)
  await db.run(sql`DROP TABLE \`_push_subscriptions_v_rels\`;`)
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
  	\`whatsapp_sessions_id\` integer,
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
  	FOREIGN KEY (\`whatsapp_sessions_id\`) REFERENCES \`whatsapp_sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`vacancies_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_applications_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_application_documents_id\`) REFERENCES \`job_application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`careers_audit_id\`) REFERENCES \`careers_audit\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`adjustments_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`risk_flags_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "whatsapp_sessions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "whatsapp_sessions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_whatsapp_sessions_id_idx\` ON \`payload_locked_documents_rels\` (\`whatsapp_sessions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_vacancies_id_idx\` ON \`payload_locked_documents_rels\` (\`vacancies_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`job_applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_application_documents__idx\` ON \`payload_locked_documents_rels\` (\`job_application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_careers_audit_id_idx\` ON \`payload_locked_documents_rels\` (\`careers_audit_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_adjustments_id_idx\` ON \`payload_locked_documents_rels\` (\`adjustments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_risk_flags_id_idx\` ON \`payload_locked_documents_rels\` (\`risk_flags_id\`);`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`app_pin_hash\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`app_pin_fails\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`passkeys\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`push_enabled\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_app_pin_hash\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_app_pin_fails\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_passkeys\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_push_enabled\`;`)
}
