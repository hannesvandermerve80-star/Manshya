import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`atms\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`terminal_id\` text NOT NULL,
  	\`display_name\` text NOT NULL,
  	\`status\` text DEFAULT 'commissioning' NOT NULL,
  	\`location_address\` text NOT NULL,
  	\`location_city\` text NOT NULL,
  	\`location_site_type\` text,
  	\`accepts_deposits\` integer DEFAULT false,
  	\`cash_notes20\` numeric DEFAULT 0,
  	\`cash_notes50\` numeric DEFAULT 0,
  	\`cash_notes100\` numeric DEFAULT 0,
  	\`key_hash\` text,
  	\`failed_code_attempts\` numeric DEFAULT 0,
  	\`code_locked_until\` text,
  	\`last_heartbeat_at\` text,
  	\`application_version\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`atms_terminal_id_idx\` ON \`atms\` (\`terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`atms_status_idx\` ON \`atms\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`atms_key_hash_idx\` ON \`atms\` (\`key_hash\`);`)
  await db.run(sql`CREATE INDEX \`atms_updated_at_idx\` ON \`atms\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`atms_created_at_idx\` ON \`atms\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`atms_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atms_rels_order_idx\` ON \`atms_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`atms_rels_parent_idx\` ON \`atms_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`atms_rels_path_idx\` ON \`atms_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`atms_rels_admins_id_idx\` ON \`atms_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`atms_rels_users_id_idx\` ON \`atms_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_atms_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_terminal_id\` text NOT NULL,
  	\`version_display_name\` text NOT NULL,
  	\`version_status\` text DEFAULT 'commissioning' NOT NULL,
  	\`version_location_address\` text NOT NULL,
  	\`version_location_city\` text NOT NULL,
  	\`version_location_site_type\` text,
  	\`version_accepts_deposits\` integer DEFAULT false,
  	\`version_cash_notes20\` numeric DEFAULT 0,
  	\`version_cash_notes50\` numeric DEFAULT 0,
  	\`version_cash_notes100\` numeric DEFAULT 0,
  	\`version_key_hash\` text,
  	\`version_failed_code_attempts\` numeric DEFAULT 0,
  	\`version_code_locked_until\` text,
  	\`version_last_heartbeat_at\` text,
  	\`version_application_version\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_atms_v_parent_idx\` ON \`_atms_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_version_terminal_id_idx\` ON \`_atms_v\` (\`version_terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_version_status_idx\` ON \`_atms_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_version_key_hash_idx\` ON \`_atms_v\` (\`version_key_hash\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_version_updated_at_idx\` ON \`_atms_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_version_created_at_idx\` ON \`_atms_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_created_at_idx\` ON \`_atms_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_updated_at_idx\` ON \`_atms_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_atms_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_atms_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atms_v_rels_order_idx\` ON \`_atms_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_rels_parent_idx\` ON \`_atms_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_rels_path_idx\` ON \`_atms_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_rels_admins_id_idx\` ON \`_atms_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_rels_users_id_idx\` ON \`_atms_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`atm_transactions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text NOT NULL,
  	\`terminal_id\` integer NOT NULL,
  	\`type\` text NOT NULL,
  	\`status\` text NOT NULL,
  	\`account_id\` integer,
  	\`owner_id\` integer,
  	\`amount\` numeric,
  	\`notes\` text,
  	\`ledger_reference\` text,
  	\`note\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`terminal_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`atm_transactions_reference_idx\` ON \`atm_transactions\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_terminal_idx\` ON \`atm_transactions\` (\`terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_type_idx\` ON \`atm_transactions\` (\`type\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_status_idx\` ON \`atm_transactions\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_account_idx\` ON \`atm_transactions\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_owner_idx\` ON \`atm_transactions\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_ledger_reference_idx\` ON \`atm_transactions\` (\`ledger_reference\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_updated_at_idx\` ON \`atm_transactions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_created_at_idx\` ON \`atm_transactions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`atm_transactions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atm_transactions_rels_order_idx\` ON \`atm_transactions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_rels_parent_idx\` ON \`atm_transactions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_rels_path_idx\` ON \`atm_transactions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_rels_admins_id_idx\` ON \`atm_transactions_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_transactions_rels_users_id_idx\` ON \`atm_transactions_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_atm_transactions_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text NOT NULL,
  	\`version_terminal_id\` integer NOT NULL,
  	\`version_type\` text NOT NULL,
  	\`version_status\` text NOT NULL,
  	\`version_account_id\` integer,
  	\`version_owner_id\` integer,
  	\`version_amount\` numeric,
  	\`version_notes\` text,
  	\`version_ledger_reference\` text,
  	\`version_note\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_terminal_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_parent_idx\` ON \`_atm_transactions_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_reference_idx\` ON \`_atm_transactions_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_terminal_idx\` ON \`_atm_transactions_v\` (\`version_terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_type_idx\` ON \`_atm_transactions_v\` (\`version_type\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_status_idx\` ON \`_atm_transactions_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_account_idx\` ON \`_atm_transactions_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_owner_idx\` ON \`_atm_transactions_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_ledger_reference_idx\` ON \`_atm_transactions_v\` (\`version_ledger_reference\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_updated_at_idx\` ON \`_atm_transactions_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_created_at_idx\` ON \`_atm_transactions_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_created_at_idx\` ON \`_atm_transactions_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_updated_at_idx\` ON \`_atm_transactions_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_atm_transactions_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_atm_transactions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_rels_order_idx\` ON \`_atm_transactions_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_rels_parent_idx\` ON \`_atm_transactions_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_rels_path_idx\` ON \`_atm_transactions_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_rels_admins_id_idx\` ON \`_atm_transactions_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_rels_users_id_idx\` ON \`_atm_transactions_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`atm_sessions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`code_hash\` text NOT NULL,
  	\`token_hash\` text,
  	\`terminal_id\` integer NOT NULL,
  	\`status\` text DEFAULT 'pending' NOT NULL,
  	\`owner_id\` integer,
  	\`account_id\` integer,
  	\`expires_at\` text NOT NULL,
  	\`approved_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`terminal_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`atm_sessions_code_hash_idx\` ON \`atm_sessions\` (\`code_hash\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_token_hash_idx\` ON \`atm_sessions\` (\`token_hash\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_terminal_idx\` ON \`atm_sessions\` (\`terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_status_idx\` ON \`atm_sessions\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_owner_idx\` ON \`atm_sessions\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_account_idx\` ON \`atm_sessions\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_expires_at_idx\` ON \`atm_sessions\` (\`expires_at\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_updated_at_idx\` ON \`atm_sessions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_created_at_idx\` ON \`atm_sessions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`atm_sessions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atm_sessions_rels_order_idx\` ON \`atm_sessions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_rels_parent_idx\` ON \`atm_sessions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_rels_path_idx\` ON \`atm_sessions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_rels_admins_id_idx\` ON \`atm_sessions_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_sessions_rels_users_id_idx\` ON \`atm_sessions_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_atm_sessions_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_code_hash\` text NOT NULL,
  	\`version_token_hash\` text,
  	\`version_terminal_id\` integer NOT NULL,
  	\`version_status\` text DEFAULT 'pending' NOT NULL,
  	\`version_owner_id\` integer,
  	\`version_account_id\` integer,
  	\`version_expires_at\` text NOT NULL,
  	\`version_approved_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_sessions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_terminal_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_parent_idx\` ON \`_atm_sessions_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_code_hash_idx\` ON \`_atm_sessions_v\` (\`version_code_hash\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_token_hash_idx\` ON \`_atm_sessions_v\` (\`version_token_hash\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_terminal_idx\` ON \`_atm_sessions_v\` (\`version_terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_status_idx\` ON \`_atm_sessions_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_owner_idx\` ON \`_atm_sessions_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_account_idx\` ON \`_atm_sessions_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_expires_at_idx\` ON \`_atm_sessions_v\` (\`version_expires_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_updated_at_idx\` ON \`_atm_sessions_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_version_version_created_at_idx\` ON \`_atm_sessions_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_created_at_idx\` ON \`_atm_sessions_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_updated_at_idx\` ON \`_atm_sessions_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_atm_sessions_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_atm_sessions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_rels_order_idx\` ON \`_atm_sessions_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_rels_parent_idx\` ON \`_atm_sessions_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_rels_path_idx\` ON \`_atm_sessions_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_rels_admins_id_idx\` ON \`_atm_sessions_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_sessions_v_rels_users_id_idx\` ON \`_atm_sessions_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`atms_id\` integer REFERENCES atms(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`atm_transactions_id\` integer REFERENCES atm_transactions(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`atm_sessions_id\` integer REFERENCES atm_sessions(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atms_id_idx\` ON \`payload_locked_documents_rels\` (\`atms_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_sessions_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_sessions_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`atms\`;`)
  await db.run(sql`DROP TABLE \`atms_rels\`;`)
  await db.run(sql`DROP TABLE \`_atms_v\`;`)
  await db.run(sql`DROP TABLE \`_atms_v_rels\`;`)
  await db.run(sql`DROP TABLE \`atm_transactions\`;`)
  await db.run(sql`DROP TABLE \`atm_transactions_rels\`;`)
  await db.run(sql`DROP TABLE \`_atm_transactions_v\`;`)
  await db.run(sql`DROP TABLE \`_atm_transactions_v_rels\`;`)
  await db.run(sql`DROP TABLE \`atm_sessions\`;`)
  await db.run(sql`DROP TABLE \`atm_sessions_rels\`;`)
  await db.run(sql`DROP TABLE \`_atm_sessions_v\`;`)
  await db.run(sql`DROP TABLE \`_atm_sessions_v_rels\`;`)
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
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "whatsapp_sessions_id", "push_subscriptions_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id" FROM \`payload_locked_documents_rels\`;`)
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
