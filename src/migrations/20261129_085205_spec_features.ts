import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`notifications\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`title\` text NOT NULL,
  	\`body\` text NOT NULL,
  	\`kind\` text DEFAULT 'info',
  	\`read_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`notifications_owner_idx\` ON \`notifications\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`notifications_updated_at_idx\` ON \`notifications\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`notifications_created_at_idx\` ON \`notifications\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`notifications_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`notifications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`notifications_rels_order_idx\` ON \`notifications_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`notifications_rels_parent_idx\` ON \`notifications_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`notifications_rels_path_idx\` ON \`notifications_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`notifications_rels_admins_id_idx\` ON \`notifications_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`notifications_rels_users_id_idx\` ON \`notifications_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_notifications_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_title\` text NOT NULL,
  	\`version_body\` text NOT NULL,
  	\`version_kind\` text DEFAULT 'info',
  	\`version_read_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`notifications\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_notifications_v_parent_idx\` ON \`_notifications_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_version_version_owner_idx\` ON \`_notifications_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_version_version_updated_at_idx\` ON \`_notifications_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_version_version_created_at_idx\` ON \`_notifications_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_created_at_idx\` ON \`_notifications_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_updated_at_idx\` ON \`_notifications_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_notifications_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_notifications_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_notifications_v_rels_order_idx\` ON \`_notifications_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_rels_parent_idx\` ON \`_notifications_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_rels_path_idx\` ON \`_notifications_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_rels_admins_id_idx\` ON \`_notifications_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_notifications_v_rels_users_id_idx\` ON \`_notifications_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`beneficiaries\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`name\` text NOT NULL,
  	\`kind\` text NOT NULL,
  	\`account_number\` text,
  	\`holder_name\` text,
  	\`details\` text,
  	\`removed_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`beneficiaries_owner_idx\` ON \`beneficiaries\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`beneficiaries_updated_at_idx\` ON \`beneficiaries\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`beneficiaries_created_at_idx\` ON \`beneficiaries\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`beneficiaries_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`beneficiaries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`beneficiaries_rels_order_idx\` ON \`beneficiaries_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`beneficiaries_rels_parent_idx\` ON \`beneficiaries_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`beneficiaries_rels_path_idx\` ON \`beneficiaries_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`beneficiaries_rels_admins_id_idx\` ON \`beneficiaries_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`beneficiaries_rels_users_id_idx\` ON \`beneficiaries_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_beneficiaries_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_name\` text NOT NULL,
  	\`version_kind\` text NOT NULL,
  	\`version_account_number\` text,
  	\`version_holder_name\` text,
  	\`version_details\` text,
  	\`version_removed_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`beneficiaries\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_parent_idx\` ON \`_beneficiaries_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_version_version_owner_idx\` ON \`_beneficiaries_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_version_version_updated_at_idx\` ON \`_beneficiaries_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_version_version_created_at_idx\` ON \`_beneficiaries_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_created_at_idx\` ON \`_beneficiaries_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_updated_at_idx\` ON \`_beneficiaries_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_beneficiaries_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_beneficiaries_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_rels_order_idx\` ON \`_beneficiaries_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_rels_parent_idx\` ON \`_beneficiaries_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_rels_path_idx\` ON \`_beneficiaries_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_rels_admins_id_idx\` ON \`_beneficiaries_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_beneficiaries_v_rels_users_id_idx\` ON \`_beneficiaries_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`bill_payments\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text,
  	\`account_id\` integer NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`category\` text NOT NULL,
  	\`biller\` text NOT NULL,
  	\`customer_reference\` text NOT NULL,
  	\`amount\` numeric NOT NULL,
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
  await db.run(sql`CREATE UNIQUE INDEX \`bill_payments_reference_idx\` ON \`bill_payments\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_account_idx\` ON \`bill_payments\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_owner_idx\` ON \`bill_payments\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_transaction_idx\` ON \`bill_payments\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_updated_at_idx\` ON \`bill_payments\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_created_at_idx\` ON \`bill_payments\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`bill_payments_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`bill_payments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`bill_payments_rels_order_idx\` ON \`bill_payments_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_rels_parent_idx\` ON \`bill_payments_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_rels_path_idx\` ON \`bill_payments_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_rels_admins_id_idx\` ON \`bill_payments_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_rels_users_id_idx\` ON \`bill_payments_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_bill_payments_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text,
  	\`version_account_id\` integer NOT NULL,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_category\` text NOT NULL,
  	\`version_biller\` text NOT NULL,
  	\`version_customer_reference\` text NOT NULL,
  	\`version_amount\` numeric NOT NULL,
  	\`version_status\` text DEFAULT 'pending',
  	\`version_staff_note\` text,
  	\`version_transaction_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`bill_payments\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_parent_idx\` ON \`_bill_payments_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_reference_idx\` ON \`_bill_payments_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_account_idx\` ON \`_bill_payments_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_owner_idx\` ON \`_bill_payments_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_transaction_idx\` ON \`_bill_payments_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_updated_at_idx\` ON \`_bill_payments_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_created_at_idx\` ON \`_bill_payments_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_created_at_idx\` ON \`_bill_payments_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_updated_at_idx\` ON \`_bill_payments_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_bill_payments_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_bill_payments_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_rels_order_idx\` ON \`_bill_payments_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_rels_parent_idx\` ON \`_bill_payments_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_rels_path_idx\` ON \`_bill_payments_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_rels_admins_id_idx\` ON \`_bill_payments_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_rels_users_id_idx\` ON \`_bill_payments_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`cards\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text,
  	\`owner_id\` integer NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`status\` text DEFAULT 'requested',
  	\`last4\` text,
  	\`expiry\` text,
  	\`online_enabled\` integer DEFAULT true,
  	\`international_enabled\` integer DEFAULT false,
  	\`delivery_note\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`cards_reference_idx\` ON \`cards\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`cards_owner_idx\` ON \`cards\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`cards_account_idx\` ON \`cards\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`cards_updated_at_idx\` ON \`cards\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`cards_created_at_idx\` ON \`cards\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`cards_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`cards_rels_order_idx\` ON \`cards_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`cards_rels_parent_idx\` ON \`cards_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`cards_rels_path_idx\` ON \`cards_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`cards_rels_admins_id_idx\` ON \`cards_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`cards_rels_users_id_idx\` ON \`cards_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_cards_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_status\` text DEFAULT 'requested',
  	\`version_last4\` text,
  	\`version_expiry\` text,
  	\`version_online_enabled\` integer DEFAULT true,
  	\`version_international_enabled\` integer DEFAULT false,
  	\`version_delivery_note\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_cards_v_parent_idx\` ON \`_cards_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_version_version_reference_idx\` ON \`_cards_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_version_version_owner_idx\` ON \`_cards_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_version_version_account_idx\` ON \`_cards_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_version_version_updated_at_idx\` ON \`_cards_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_version_version_created_at_idx\` ON \`_cards_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_created_at_idx\` ON \`_cards_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_updated_at_idx\` ON \`_cards_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_cards_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_cards_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_cards_v_rels_order_idx\` ON \`_cards_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_rels_parent_idx\` ON \`_cards_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_rels_path_idx\` ON \`_cards_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_rels_admins_id_idx\` ON \`_cards_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_cards_v_rels_users_id_idx\` ON \`_cards_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`adjustments\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`kind\` text NOT NULL,
  	\`direction\` text,
  	\`amount_kwacha\` numeric NOT NULL,
  	\`reason\` text NOT NULL,
  	\`related_reference\` text,
  	\`transaction_id\` integer,
  	\`created_by_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`created_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`adjustments_account_idx\` ON \`adjustments\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_transaction_idx\` ON \`adjustments\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_created_by_idx\` ON \`adjustments\` (\`created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_updated_at_idx\` ON \`adjustments\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_created_at_idx\` ON \`adjustments\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`adjustments_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`adjustments_rels_order_idx\` ON \`adjustments_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_rels_parent_idx\` ON \`adjustments_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_rels_path_idx\` ON \`adjustments_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_rels_admins_id_idx\` ON \`adjustments_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_rels_users_id_idx\` ON \`adjustments_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_adjustments_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_account_id\` integer NOT NULL,
  	\`version_kind\` text NOT NULL,
  	\`version_direction\` text,
  	\`version_amount_kwacha\` numeric NOT NULL,
  	\`version_reason\` text NOT NULL,
  	\`version_related_reference\` text,
  	\`version_transaction_id\` integer,
  	\`version_created_by_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_created_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_adjustments_v_parent_idx\` ON \`_adjustments_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_account_idx\` ON \`_adjustments_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_transaction_idx\` ON \`_adjustments_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_created_by_idx\` ON \`_adjustments_v\` (\`version_created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_updated_at_idx\` ON \`_adjustments_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_created_at_idx\` ON \`_adjustments_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_created_at_idx\` ON \`_adjustments_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_updated_at_idx\` ON \`_adjustments_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_adjustments_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_adjustments_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_adjustments_v_rels_order_idx\` ON \`_adjustments_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_rels_parent_idx\` ON \`_adjustments_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_rels_path_idx\` ON \`_adjustments_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_rels_admins_id_idx\` ON \`_adjustments_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_rels_users_id_idx\` ON \`_adjustments_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`risk_flags\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`rule\` text NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`detail\` text,
  	\`transaction_reference\` text,
  	\`status\` text DEFAULT 'open',
  	\`note\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`risk_flags_account_idx\` ON \`risk_flags\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_updated_at_idx\` ON \`risk_flags\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_created_at_idx\` ON \`risk_flags\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`risk_flags_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`risk_flags_rels_order_idx\` ON \`risk_flags_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_rels_parent_idx\` ON \`risk_flags_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_rels_path_idx\` ON \`risk_flags_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_rels_admins_id_idx\` ON \`risk_flags_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`risk_flags_rels_users_id_idx\` ON \`risk_flags_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_risk_flags_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_rule\` text NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_detail\` text,
  	\`version_transaction_reference\` text,
  	\`version_status\` text DEFAULT 'open',
  	\`version_note\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_parent_idx\` ON \`_risk_flags_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_account_idx\` ON \`_risk_flags_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_updated_at_idx\` ON \`_risk_flags_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_version_version_created_at_idx\` ON \`_risk_flags_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_created_at_idx\` ON \`_risk_flags_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_updated_at_idx\` ON \`_risk_flags_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_risk_flags_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_risk_flags_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_rels_order_idx\` ON \`_risk_flags_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_rels_parent_idx\` ON \`_risk_flags_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_rels_path_idx\` ON \`_risk_flags_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_rels_admins_id_idx\` ON \`_risk_flags_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_risk_flags_v_rels_users_id_idx\` ON \`_risk_flags_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`admins\` ADD \`role\` text DEFAULT 'operations';`)
  // Staff who existed before roles keep full access.
  await db.run(sql`UPDATE \`admins\` SET \`role\` = 'super-admin';`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`contact_address\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`contact_city\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`contact_province\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`email_alerts\` integer DEFAULT true;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`marketing_consent\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`low_balance_threshold\` numeric DEFAULT 10000;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_contact_address\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_contact_city\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_contact_province\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_email_alerts\` integer DEFAULT true;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_marketing_consent\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_low_balance_threshold\` numeric DEFAULT 10000;`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`nickname\` text;`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`savings_target\` numeric;`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`target_date\` text;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_nickname\` text;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_savings_target\` numeric;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_target_date\` text;`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`related_reference\` text;`)
  await db.run(sql`CREATE INDEX \`transactions_related_reference_idx\` ON \`transactions\` (\`related_reference\`);`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_related_reference\` text;`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_related_reference_idx\` ON \`_transactions_v\` (\`version_related_reference\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`notifications_id\` integer REFERENCES notifications(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`beneficiaries_id\` integer REFERENCES beneficiaries(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`bill_payments_id\` integer REFERENCES bill_payments(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`cards_id\` integer REFERENCES cards(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`adjustments_id\` integer REFERENCES adjustments(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`risk_flags_id\` integer REFERENCES risk_flags(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_notifications_id_idx\` ON \`payload_locked_documents_rels\` (\`notifications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_beneficiaries_id_idx\` ON \`payload_locked_documents_rels\` (\`beneficiaries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_bill_payments_id_idx\` ON \`payload_locked_documents_rels\` (\`bill_payments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cards_id_idx\` ON \`payload_locked_documents_rels\` (\`cards_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_adjustments_id_idx\` ON \`payload_locked_documents_rels\` (\`adjustments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_risk_flags_id_idx\` ON \`payload_locked_documents_rels\` (\`risk_flags_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`notifications\`;`)
  await db.run(sql`DROP TABLE \`notifications_rels\`;`)
  await db.run(sql`DROP TABLE \`_notifications_v\`;`)
  await db.run(sql`DROP TABLE \`_notifications_v_rels\`;`)
  await db.run(sql`DROP TABLE \`beneficiaries\`;`)
  await db.run(sql`DROP TABLE \`beneficiaries_rels\`;`)
  await db.run(sql`DROP TABLE \`_beneficiaries_v\`;`)
  await db.run(sql`DROP TABLE \`_beneficiaries_v_rels\`;`)
  await db.run(sql`DROP TABLE \`bill_payments\`;`)
  await db.run(sql`DROP TABLE \`bill_payments_rels\`;`)
  await db.run(sql`DROP TABLE \`_bill_payments_v\`;`)
  await db.run(sql`DROP TABLE \`_bill_payments_v_rels\`;`)
  await db.run(sql`DROP TABLE \`cards\`;`)
  await db.run(sql`DROP TABLE \`cards_rels\`;`)
  await db.run(sql`DROP TABLE \`_cards_v\`;`)
  await db.run(sql`DROP TABLE \`_cards_v_rels\`;`)
  await db.run(sql`DROP TABLE \`adjustments\`;`)
  await db.run(sql`DROP TABLE \`adjustments_rels\`;`)
  await db.run(sql`DROP TABLE \`_adjustments_v\`;`)
  await db.run(sql`DROP TABLE \`_adjustments_v_rels\`;`)
  await db.run(sql`DROP TABLE \`risk_flags\`;`)
  await db.run(sql`DROP TABLE \`risk_flags_rels\`;`)
  await db.run(sql`DROP TABLE \`_risk_flags_v\`;`)
  await db.run(sql`DROP TABLE \`_risk_flags_v_rels\`;`)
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
  	FOREIGN KEY (\`withdrawal_requests_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "withdrawal_requests_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "withdrawal_requests_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`DROP INDEX \`transactions_related_reference_idx\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`related_reference\`;`)
  await db.run(sql`DROP INDEX \`_transactions_v_version_version_related_reference_idx\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_related_reference\`;`)
  await db.run(sql`ALTER TABLE \`admins\` DROP COLUMN \`role\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`contact_address\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`contact_city\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`contact_province\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`email_alerts\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`marketing_consent\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`low_balance_threshold\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_contact_address\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_contact_city\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_contact_province\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_email_alerts\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_marketing_consent\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_low_balance_threshold\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`nickname\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`savings_target\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`target_date\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_nickname\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_savings_target\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_target_date\`;`)
}
