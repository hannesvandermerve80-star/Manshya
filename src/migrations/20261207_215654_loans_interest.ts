import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`interest_rate_pct\` numeric;`)
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`agreement_signed\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`monthly_instalment\` numeric;`)
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`total_repayable\` numeric;`)
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`outstanding\` numeric;`)
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`disbursed_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`disbursed_at\` text;`)
  await db.run(sql`ALTER TABLE \`loan_applications\` ADD \`disbursement_transaction_id\` integer REFERENCES transactions(id);`)
  await db.run(sql`CREATE INDEX \`loan_applications_disbursed_by_idx\` ON \`loan_applications\` (\`disbursed_by_id\`);`)
  await db.run(sql`CREATE INDEX \`loan_applications_disbursement_transaction_idx\` ON \`loan_applications\` (\`disbursement_transaction_id\`);`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_interest_rate_pct\` numeric;`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_agreement_signed\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_monthly_instalment\` numeric;`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_total_repayable\` numeric;`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_outstanding\` numeric;`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_disbursed_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_disbursed_at\` text;`)
  await db.run(sql`ALTER TABLE \`_loan_applications_v\` ADD \`version_disbursement_transaction_id\` integer REFERENCES transactions(id);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_disbursed_by_idx\` ON \`_loan_applications_v\` (\`version_disbursed_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_disbursement_transa_idx\` ON \`_loan_applications_v\` (\`version_disbursement_transaction_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_loan_applications\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text,
  	\`owner_id\` integer NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`amount\` numeric NOT NULL,
  	\`term_months\` numeric NOT NULL,
  	\`purpose\` text NOT NULL,
  	\`employment\` text NOT NULL,
  	\`monthly_income\` numeric NOT NULL,
  	\`details\` text,
  	\`status\` text DEFAULT 'submitted',
  	\`staff_note\` text,
  	\`decided_by_id\` integer,
  	\`decided_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new_loan_applications\`("id", "reference", "owner_id", "account_id", "amount", "term_months", "purpose", "employment", "monthly_income", "details", "status", "staff_note", "decided_by_id", "decided_at", "updated_at", "created_at") SELECT "id", "reference", "owner_id", "account_id", "amount", "term_months", "purpose", "employment", "monthly_income", "details", "status", "staff_note", "decided_by_id", "decided_at", "updated_at", "created_at" FROM \`loan_applications\`;`)
  await db.run(sql`DROP TABLE \`loan_applications\`;`)
  await db.run(sql`ALTER TABLE \`__new_loan_applications\` RENAME TO \`loan_applications\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE UNIQUE INDEX \`loan_applications_reference_idx\` ON \`loan_applications\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`loan_applications_owner_idx\` ON \`loan_applications\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`loan_applications_account_idx\` ON \`loan_applications\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`loan_applications_status_idx\` ON \`loan_applications\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`loan_applications_decided_by_idx\` ON \`loan_applications\` (\`decided_by_id\`);`)
  await db.run(sql`CREATE INDEX \`loan_applications_updated_at_idx\` ON \`loan_applications\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`loan_applications_created_at_idx\` ON \`loan_applications\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`__new__loan_applications_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_amount\` numeric NOT NULL,
  	\`version_term_months\` numeric NOT NULL,
  	\`version_purpose\` text NOT NULL,
  	\`version_employment\` text NOT NULL,
  	\`version_monthly_income\` numeric NOT NULL,
  	\`version_details\` text,
  	\`version_status\` text DEFAULT 'submitted',
  	\`version_staff_note\` text,
  	\`version_decided_by_id\` integer,
  	\`version_decided_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`loan_applications\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new__loan_applications_v\`("id", "parent_id", "version_reference", "version_owner_id", "version_account_id", "version_amount", "version_term_months", "version_purpose", "version_employment", "version_monthly_income", "version_details", "version_status", "version_staff_note", "version_decided_by_id", "version_decided_at", "version_updated_at", "version_created_at", "created_at", "updated_at") SELECT "id", "parent_id", "version_reference", "version_owner_id", "version_account_id", "version_amount", "version_term_months", "version_purpose", "version_employment", "version_monthly_income", "version_details", "version_status", "version_staff_note", "version_decided_by_id", "version_decided_at", "version_updated_at", "version_created_at", "created_at", "updated_at" FROM \`_loan_applications_v\`;`)
  await db.run(sql`DROP TABLE \`_loan_applications_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__loan_applications_v\` RENAME TO \`_loan_applications_v\`;`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_parent_idx\` ON \`_loan_applications_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_reference_idx\` ON \`_loan_applications_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_owner_idx\` ON \`_loan_applications_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_account_idx\` ON \`_loan_applications_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_status_idx\` ON \`_loan_applications_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_decided_by_idx\` ON \`_loan_applications_v\` (\`version_decided_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_updated_at_idx\` ON \`_loan_applications_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_version_version_created_at_idx\` ON \`_loan_applications_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_created_at_idx\` ON \`_loan_applications_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_loan_applications_v_updated_at_idx\` ON \`_loan_applications_v\` (\`updated_at\`);`)
}
