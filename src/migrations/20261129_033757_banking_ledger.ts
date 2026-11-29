import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`otp_challenges\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`user_id\` integer NOT NULL,
  	\`channel\` text NOT NULL,
  	\`destination\` text NOT NULL,
  	\`code_hash\` text NOT NULL,
  	\`expires_at\` text NOT NULL,
  	\`attempts\` numeric DEFAULT 0,
  	\`consumed_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`otp_challenges_user_idx\` ON \`otp_challenges\` (\`user_id\`);`)
  await db.run(sql`CREATE INDEX \`otp_challenges_updated_at_idx\` ON \`otp_challenges\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`otp_challenges_created_at_idx\` ON \`otp_challenges\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`otp_challenges_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`otp_challenges\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`otp_challenges_rels_order_idx\` ON \`otp_challenges_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`otp_challenges_rels_parent_idx\` ON \`otp_challenges_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`otp_challenges_rels_path_idx\` ON \`otp_challenges_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`otp_challenges_rels_admins_id_idx\` ON \`otp_challenges_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`otp_challenges_rels_users_id_idx\` ON \`otp_challenges_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_otp_challenges_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_user_id\` integer NOT NULL,
  	\`version_channel\` text NOT NULL,
  	\`version_destination\` text NOT NULL,
  	\`version_code_hash\` text NOT NULL,
  	\`version_expires_at\` text NOT NULL,
  	\`version_attempts\` numeric DEFAULT 0,
  	\`version_consumed_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`otp_challenges\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_parent_idx\` ON \`_otp_challenges_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_version_version_user_idx\` ON \`_otp_challenges_v\` (\`version_user_id\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_version_version_updated_at_idx\` ON \`_otp_challenges_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_version_version_created_at_idx\` ON \`_otp_challenges_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_created_at_idx\` ON \`_otp_challenges_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_updated_at_idx\` ON \`_otp_challenges_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_otp_challenges_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_otp_challenges_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_rels_order_idx\` ON \`_otp_challenges_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_rels_parent_idx\` ON \`_otp_challenges_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_rels_path_idx\` ON \`_otp_challenges_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_rels_admins_id_idx\` ON \`_otp_challenges_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_otp_challenges_v_rels_users_id_idx\` ON \`_otp_challenges_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`accounts\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`account_number\` text NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`application_id\` integer,
  	\`type\` text DEFAULT 'Everyday',
  	\`currency\` text DEFAULT 'ZMW',
  	\`status\` text DEFAULT 'pending-approval',
  	\`balance\` numeric DEFAULT 0,
  	\`activated_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`application_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`accounts_account_number_idx\` ON \`accounts\` (\`account_number\`);`)
  await db.run(sql`CREATE INDEX \`accounts_owner_idx\` ON \`accounts\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`accounts_application_idx\` ON \`accounts\` (\`application_id\`);`)
  await db.run(sql`CREATE INDEX \`accounts_status_idx\` ON \`accounts\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`accounts_updated_at_idx\` ON \`accounts\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`accounts_created_at_idx\` ON \`accounts\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`accounts_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`accounts_rels_order_idx\` ON \`accounts_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`accounts_rels_parent_idx\` ON \`accounts_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`accounts_rels_path_idx\` ON \`accounts_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`accounts_rels_admins_id_idx\` ON \`accounts_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`accounts_rels_users_id_idx\` ON \`accounts_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_accounts_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_account_number\` text NOT NULL,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_application_id\` integer,
  	\`version_type\` text DEFAULT 'Everyday',
  	\`version_currency\` text DEFAULT 'ZMW',
  	\`version_status\` text DEFAULT 'pending-approval',
  	\`version_balance\` numeric DEFAULT 0,
  	\`version_activated_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_application_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_accounts_v_parent_idx\` ON \`_accounts_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_version_version_account_number_idx\` ON \`_accounts_v\` (\`version_account_number\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_version_version_owner_idx\` ON \`_accounts_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_version_version_application_idx\` ON \`_accounts_v\` (\`version_application_id\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_version_version_status_idx\` ON \`_accounts_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_version_version_updated_at_idx\` ON \`_accounts_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_version_version_created_at_idx\` ON \`_accounts_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_created_at_idx\` ON \`_accounts_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_updated_at_idx\` ON \`_accounts_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_accounts_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_accounts_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_accounts_v_rels_order_idx\` ON \`_accounts_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_rels_parent_idx\` ON \`_accounts_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_rels_path_idx\` ON \`_accounts_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_rels_admins_id_idx\` ON \`_accounts_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_rels_users_id_idx\` ON \`_accounts_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`transactions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`type\` text NOT NULL,
  	\`direction\` text NOT NULL,
  	\`amount\` numeric NOT NULL,
  	\`balance_after\` numeric NOT NULL,
  	\`narrative\` text NOT NULL,
  	\`counterparty_account\` text,
  	\`counterparty_name\` text,
  	\`group_id\` text,
  	\`status\` text DEFAULT 'posted',
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`transactions_reference_idx\` ON \`transactions\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`transactions_account_idx\` ON \`transactions\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_owner_idx\` ON \`transactions\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_group_id_idx\` ON \`transactions\` (\`group_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_updated_at_idx\` ON \`transactions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`transactions_created_at_idx\` ON \`transactions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`transactions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`transactions_rels_order_idx\` ON \`transactions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`transactions_rels_parent_idx\` ON \`transactions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_rels_path_idx\` ON \`transactions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`transactions_rels_admins_id_idx\` ON \`transactions_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_rels_users_id_idx\` ON \`transactions_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_transactions_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_type\` text NOT NULL,
  	\`version_direction\` text NOT NULL,
  	\`version_amount\` numeric NOT NULL,
  	\`version_balance_after\` numeric NOT NULL,
  	\`version_narrative\` text NOT NULL,
  	\`version_counterparty_account\` text,
  	\`version_counterparty_name\` text,
  	\`version_group_id\` text,
  	\`version_status\` text DEFAULT 'posted',
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_transactions_v_parent_idx\` ON \`_transactions_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_reference_idx\` ON \`_transactions_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_account_idx\` ON \`_transactions_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_owner_idx\` ON \`_transactions_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_group_id_idx\` ON \`_transactions_v\` (\`version_group_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_updated_at_idx\` ON \`_transactions_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_created_at_idx\` ON \`_transactions_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_created_at_idx\` ON \`_transactions_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_updated_at_idx\` ON \`_transactions_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_transactions_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_transactions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_order_idx\` ON \`_transactions_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_parent_idx\` ON \`_transactions_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_path_idx\` ON \`_transactions_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_admins_id_idx\` ON \`_transactions_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_users_id_idx\` ON \`_transactions_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`deposits\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`amount_kwacha\` numeric NOT NULL,
  	\`method\` text NOT NULL,
  	\`external_reference\` text NOT NULL,
  	\`received_at\` text,
  	\`note\` text,
  	\`transaction_id\` integer,
  	\`created_by_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`created_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`deposits_account_idx\` ON \`deposits\` (\`account_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`deposits_external_reference_idx\` ON \`deposits\` (\`external_reference\`);`)
  await db.run(sql`CREATE INDEX \`deposits_transaction_idx\` ON \`deposits\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`deposits_created_by_idx\` ON \`deposits\` (\`created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`deposits_updated_at_idx\` ON \`deposits\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`deposits_created_at_idx\` ON \`deposits\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`deposits_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`deposits\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`deposits_rels_order_idx\` ON \`deposits_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`deposits_rels_parent_idx\` ON \`deposits_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`deposits_rels_path_idx\` ON \`deposits_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`deposits_rels_admins_id_idx\` ON \`deposits_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`deposits_rels_users_id_idx\` ON \`deposits_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_deposits_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_account_id\` integer NOT NULL,
  	\`version_amount_kwacha\` numeric NOT NULL,
  	\`version_method\` text NOT NULL,
  	\`version_external_reference\` text NOT NULL,
  	\`version_received_at\` text,
  	\`version_note\` text,
  	\`version_transaction_id\` integer,
  	\`version_created_by_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`deposits\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_created_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_deposits_v_parent_idx\` ON \`_deposits_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_version_version_account_idx\` ON \`_deposits_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_version_version_external_reference_idx\` ON \`_deposits_v\` (\`version_external_reference\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_version_version_transaction_idx\` ON \`_deposits_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_version_version_created_by_idx\` ON \`_deposits_v\` (\`version_created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_version_version_updated_at_idx\` ON \`_deposits_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_version_version_created_at_idx\` ON \`_deposits_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_created_at_idx\` ON \`_deposits_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_updated_at_idx\` ON \`_deposits_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_deposits_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_deposits_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_deposits_v_rels_order_idx\` ON \`_deposits_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_rels_parent_idx\` ON \`_deposits_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_rels_path_idx\` ON \`_deposits_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_rels_admins_id_idx\` ON \`_deposits_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_deposits_v_rels_users_id_idx\` ON \`_deposits_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`withdrawal_requests\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text,
  	\`account_id\` integer NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`amount\` numeric NOT NULL,
  	\`payout_method\` text NOT NULL,
  	\`payout_details\` text NOT NULL,
  	\`status\` text DEFAULT 'pending',
  	\`staff_note\` text,
  	\`transaction_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`withdrawal_requests_reference_idx\` ON \`withdrawal_requests\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_account_idx\` ON \`withdrawal_requests\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_owner_idx\` ON \`withdrawal_requests\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_transaction_idx\` ON \`withdrawal_requests\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_updated_at_idx\` ON \`withdrawal_requests\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_created_at_idx\` ON \`withdrawal_requests\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`withdrawal_requests_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_rels_order_idx\` ON \`withdrawal_requests_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_rels_parent_idx\` ON \`withdrawal_requests_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_rels_path_idx\` ON \`withdrawal_requests_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_rels_admins_id_idx\` ON \`withdrawal_requests_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_rels_users_id_idx\` ON \`withdrawal_requests_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_withdrawal_requests_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text,
  	\`version_account_id\` integer NOT NULL,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_amount\` numeric NOT NULL,
  	\`version_payout_method\` text NOT NULL,
  	\`version_payout_details\` text NOT NULL,
  	\`version_status\` text DEFAULT 'pending',
  	\`version_staff_note\` text,
  	\`version_transaction_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_parent_idx\` ON \`_withdrawal_requests_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_reference_idx\` ON \`_withdrawal_requests_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_account_idx\` ON \`_withdrawal_requests_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_owner_idx\` ON \`_withdrawal_requests_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_transaction_idx\` ON \`_withdrawal_requests_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_updated_at_idx\` ON \`_withdrawal_requests_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_created_at_idx\` ON \`_withdrawal_requests_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_created_at_idx\` ON \`_withdrawal_requests_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_updated_at_idx\` ON \`_withdrawal_requests_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_withdrawal_requests_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_withdrawal_requests_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_rels_order_idx\` ON \`_withdrawal_requests_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_rels_parent_idx\` ON \`_withdrawal_requests_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_rels_path_idx\` ON \`_withdrawal_requests_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_rels_admins_id_idx\` ON \`_withdrawal_requests_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_rels_users_id_idx\` ON \`_withdrawal_requests_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`email_verified_at\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`phone_verified_at\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`verified_phone\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_email_verified_at\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_phone_verified_at\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_verified_phone\` text;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`otp_challenges_id\` integer REFERENCES otp_challenges(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`accounts_id\` integer REFERENCES accounts(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`transactions_id\` integer REFERENCES transactions(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`deposits_id\` integer REFERENCES deposits(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`withdrawal_requests_id\` integer REFERENCES withdrawal_requests(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_otp_challenges_id_idx\` ON \`payload_locked_documents_rels\` (\`otp_challenges_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_deposits_id_idx\` ON \`payload_locked_documents_rels\` (\`deposits_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_withdrawal_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`withdrawal_requests_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`otp_challenges\`;`)
  await db.run(sql`DROP TABLE \`otp_challenges_rels\`;`)
  await db.run(sql`DROP TABLE \`_otp_challenges_v\`;`)
  await db.run(sql`DROP TABLE \`_otp_challenges_v_rels\`;`)
  await db.run(sql`DROP TABLE \`accounts\`;`)
  await db.run(sql`DROP TABLE \`accounts_rels\`;`)
  await db.run(sql`DROP TABLE \`_accounts_v\`;`)
  await db.run(sql`DROP TABLE \`_accounts_v_rels\`;`)
  await db.run(sql`DROP TABLE \`transactions\`;`)
  await db.run(sql`DROP TABLE \`transactions_rels\`;`)
  await db.run(sql`DROP TABLE \`_transactions_v\`;`)
  await db.run(sql`DROP TABLE \`_transactions_v_rels\`;`)
  await db.run(sql`DROP TABLE \`deposits\`;`)
  await db.run(sql`DROP TABLE \`deposits_rels\`;`)
  await db.run(sql`DROP TABLE \`_deposits_v\`;`)
  await db.run(sql`DROP TABLE \`_deposits_v_rels\`;`)
  await db.run(sql`DROP TABLE \`withdrawal_requests\`;`)
  await db.run(sql`DROP TABLE \`withdrawal_requests_rels\`;`)
  await db.run(sql`DROP TABLE \`_withdrawal_requests_v\`;`)
  await db.run(sql`DROP TABLE \`_withdrawal_requests_v_rels\`;`)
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
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`folders_id\`) REFERENCES \`folders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tags_id\`) REFERENCES \`tags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`applications_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`application_documents_id\`) REFERENCES \`application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`support_requests_id\`) REFERENCES \`support_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`email_verified_at\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`phone_verified_at\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`verified_phone\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_email_verified_at\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_phone_verified_at\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_verified_phone\`;`)
}
