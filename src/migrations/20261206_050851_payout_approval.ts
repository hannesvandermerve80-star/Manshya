import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`withdrawal_requests\` ADD \`approved_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`withdrawal_requests\` ADD \`approved_at\` text;`)
  await db.run(sql`ALTER TABLE \`withdrawal_requests\` ADD \`paid_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_approved_by_idx\` ON \`withdrawal_requests\` (\`approved_by_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_paid_by_idx\` ON \`withdrawal_requests\` (\`paid_by_id\`);`)
  await db.run(sql`ALTER TABLE \`_withdrawal_requests_v\` ADD \`version_approved_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`_withdrawal_requests_v\` ADD \`version_approved_at\` text;`)
  await db.run(sql`ALTER TABLE \`_withdrawal_requests_v\` ADD \`version_paid_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_approved_by_idx\` ON \`_withdrawal_requests_v\` (\`version_approved_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_paid_by_idx\` ON \`_withdrawal_requests_v\` (\`version_paid_by_id\`);`)
  await db.run(sql`ALTER TABLE \`bill_payments\` ADD \`approved_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`bill_payments\` ADD \`paid_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`CREATE INDEX \`bill_payments_approved_by_idx\` ON \`bill_payments\` (\`approved_by_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_paid_by_idx\` ON \`bill_payments\` (\`paid_by_id\`);`)
  await db.run(sql`ALTER TABLE \`_bill_payments_v\` ADD \`version_approved_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`_bill_payments_v\` ADD \`version_paid_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_approved_by_idx\` ON \`_bill_payments_v\` (\`version_approved_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_paid_by_idx\` ON \`_bill_payments_v\` (\`version_paid_by_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_withdrawal_requests\` (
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
  await db.run(sql`INSERT INTO \`__new_withdrawal_requests\`("id", "reference", "account_id", "owner_id", "amount", "payout_method", "payout_details", "status", "staff_note", "transaction_id", "updated_at", "created_at") SELECT "id", "reference", "account_id", "owner_id", "amount", "payout_method", "payout_details", "status", "staff_note", "transaction_id", "updated_at", "created_at" FROM \`withdrawal_requests\`;`)
  await db.run(sql`DROP TABLE \`withdrawal_requests\`;`)
  await db.run(sql`ALTER TABLE \`__new_withdrawal_requests\` RENAME TO \`withdrawal_requests\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE UNIQUE INDEX \`withdrawal_requests_reference_idx\` ON \`withdrawal_requests\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_account_idx\` ON \`withdrawal_requests\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_owner_idx\` ON \`withdrawal_requests\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_transaction_idx\` ON \`withdrawal_requests\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_updated_at_idx\` ON \`withdrawal_requests\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`withdrawal_requests_created_at_idx\` ON \`withdrawal_requests\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`__new__withdrawal_requests_v\` (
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
  await db.run(sql`INSERT INTO \`__new__withdrawal_requests_v\`("id", "parent_id", "version_reference", "version_account_id", "version_owner_id", "version_amount", "version_payout_method", "version_payout_details", "version_status", "version_staff_note", "version_transaction_id", "version_updated_at", "version_created_at", "created_at", "updated_at") SELECT "id", "parent_id", "version_reference", "version_account_id", "version_owner_id", "version_amount", "version_payout_method", "version_payout_details", "version_status", "version_staff_note", "version_transaction_id", "version_updated_at", "version_created_at", "created_at", "updated_at" FROM \`_withdrawal_requests_v\`;`)
  await db.run(sql`DROP TABLE \`_withdrawal_requests_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__withdrawal_requests_v\` RENAME TO \`_withdrawal_requests_v\`;`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_parent_idx\` ON \`_withdrawal_requests_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_reference_idx\` ON \`_withdrawal_requests_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_account_idx\` ON \`_withdrawal_requests_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_owner_idx\` ON \`_withdrawal_requests_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_transaction_idx\` ON \`_withdrawal_requests_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_updated_at_idx\` ON \`_withdrawal_requests_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_version_version_created_at_idx\` ON \`_withdrawal_requests_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_created_at_idx\` ON \`_withdrawal_requests_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_withdrawal_requests_v_updated_at_idx\` ON \`_withdrawal_requests_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`__new_bill_payments\` (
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
  await db.run(sql`INSERT INTO \`__new_bill_payments\`("id", "reference", "account_id", "owner_id", "category", "biller", "customer_reference", "amount", "status", "staff_note", "transaction_id", "updated_at", "created_at") SELECT "id", "reference", "account_id", "owner_id", "category", "biller", "customer_reference", "amount", "status", "staff_note", "transaction_id", "updated_at", "created_at" FROM \`bill_payments\`;`)
  await db.run(sql`DROP TABLE \`bill_payments\`;`)
  await db.run(sql`ALTER TABLE \`__new_bill_payments\` RENAME TO \`bill_payments\`;`)
  await db.run(sql`CREATE UNIQUE INDEX \`bill_payments_reference_idx\` ON \`bill_payments\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_account_idx\` ON \`bill_payments\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_owner_idx\` ON \`bill_payments\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_transaction_idx\` ON \`bill_payments\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_updated_at_idx\` ON \`bill_payments\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`bill_payments_created_at_idx\` ON \`bill_payments\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`__new__bill_payments_v\` (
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
  await db.run(sql`INSERT INTO \`__new__bill_payments_v\`("id", "parent_id", "version_reference", "version_account_id", "version_owner_id", "version_category", "version_biller", "version_customer_reference", "version_amount", "version_status", "version_staff_note", "version_transaction_id", "version_updated_at", "version_created_at", "created_at", "updated_at") SELECT "id", "parent_id", "version_reference", "version_account_id", "version_owner_id", "version_category", "version_biller", "version_customer_reference", "version_amount", "version_status", "version_staff_note", "version_transaction_id", "version_updated_at", "version_created_at", "created_at", "updated_at" FROM \`_bill_payments_v\`;`)
  await db.run(sql`DROP TABLE \`_bill_payments_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__bill_payments_v\` RENAME TO \`_bill_payments_v\`;`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_parent_idx\` ON \`_bill_payments_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_reference_idx\` ON \`_bill_payments_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_account_idx\` ON \`_bill_payments_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_owner_idx\` ON \`_bill_payments_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_transaction_idx\` ON \`_bill_payments_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_updated_at_idx\` ON \`_bill_payments_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_version_version_created_at_idx\` ON \`_bill_payments_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_created_at_idx\` ON \`_bill_payments_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_bill_payments_v_updated_at_idx\` ON \`_bill_payments_v\` (\`updated_at\`);`)
}
