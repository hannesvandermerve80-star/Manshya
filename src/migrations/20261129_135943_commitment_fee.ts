import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`commitment_fees\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`amount_kwacha\` numeric NOT NULL,
  	\`method\` text NOT NULL,
  	\`external_reference\` text NOT NULL,
  	\`received_at\` text,
  	\`note\` text,
  	\`amount\` numeric,
  	\`created_by_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`created_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`commitment_fees_account_idx\` ON \`commitment_fees\` (\`account_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`commitment_fees_external_reference_idx\` ON \`commitment_fees\` (\`external_reference\`);`)
  await db.run(sql`CREATE INDEX \`commitment_fees_created_by_idx\` ON \`commitment_fees\` (\`created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`commitment_fees_updated_at_idx\` ON \`commitment_fees\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`commitment_fees_created_at_idx\` ON \`commitment_fees\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`commitment_fees_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`commitment_fees\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`commitment_fees_rels_order_idx\` ON \`commitment_fees_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`commitment_fees_rels_parent_idx\` ON \`commitment_fees_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`commitment_fees_rels_path_idx\` ON \`commitment_fees_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`commitment_fees_rels_admins_id_idx\` ON \`commitment_fees_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`commitment_fees_rels_users_id_idx\` ON \`commitment_fees_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_commitment_fees_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_account_id\` integer NOT NULL,
  	\`version_amount_kwacha\` numeric NOT NULL,
  	\`version_method\` text NOT NULL,
  	\`version_external_reference\` text NOT NULL,
  	\`version_received_at\` text,
  	\`version_note\` text,
  	\`version_amount\` numeric,
  	\`version_created_by_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`commitment_fees\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_created_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_parent_idx\` ON \`_commitment_fees_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_version_version_account_idx\` ON \`_commitment_fees_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_version_version_external_reference_idx\` ON \`_commitment_fees_v\` (\`version_external_reference\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_version_version_created_by_idx\` ON \`_commitment_fees_v\` (\`version_created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_version_version_updated_at_idx\` ON \`_commitment_fees_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_version_version_created_at_idx\` ON \`_commitment_fees_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_created_at_idx\` ON \`_commitment_fees_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_updated_at_idx\` ON \`_commitment_fees_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_commitment_fees_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_commitment_fees_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_rels_order_idx\` ON \`_commitment_fees_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_rels_parent_idx\` ON \`_commitment_fees_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_rels_path_idx\` ON \`_commitment_fees_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_rels_admins_id_idx\` ON \`_commitment_fees_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_commitment_fees_v_rels_users_id_idx\` ON \`_commitment_fees_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`commitment_accepted_at\` text;`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`commitment_terms_version\` text;`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`commitment_paid_at\` text;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_commitment_accepted_at\` text;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_commitment_terms_version\` text;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_commitment_paid_at\` text;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`commitment_fees_id\` integer REFERENCES commitment_fees(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_commitment_fees_id_idx\` ON \`payload_locked_documents_rels\` (\`commitment_fees_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`commitment_fees\`;`)
  await db.run(sql`DROP TABLE \`commitment_fees_rels\`;`)
  await db.run(sql`DROP TABLE \`_commitment_fees_v\`;`)
  await db.run(sql`DROP TABLE \`_commitment_fees_v_rels\`;`)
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
  	\`withdrawal_requests_id\` integer,
  	\`notifications_id\` integer,
  	\`beneficiaries_id\` integer,
  	\`bill_payments_id\` integer,
  	\`cards_id\` integer,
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
  	FOREIGN KEY (\`withdrawal_requests_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`notifications_id\`) REFERENCES \`notifications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`beneficiaries_id\`) REFERENCES \`beneficiaries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`bill_payments_id\`) REFERENCES \`bill_payments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`cards_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`adjustments_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`risk_flags_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "adjustments_id", "risk_flags_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "adjustments_id", "risk_flags_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_withdrawal_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`withdrawal_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_notifications_id_idx\` ON \`payload_locked_documents_rels\` (\`notifications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_beneficiaries_id_idx\` ON \`payload_locked_documents_rels\` (\`beneficiaries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_bill_payments_id_idx\` ON \`payload_locked_documents_rels\` (\`bill_payments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cards_id_idx\` ON \`payload_locked_documents_rels\` (\`cards_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_adjustments_id_idx\` ON \`payload_locked_documents_rels\` (\`adjustments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_risk_flags_id_idx\` ON \`payload_locked_documents_rels\` (\`risk_flags_id\`);`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`commitment_accepted_at\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`commitment_terms_version\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`commitment_paid_at\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_commitment_accepted_at\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_commitment_terms_version\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_commitment_paid_at\`;`)
}
