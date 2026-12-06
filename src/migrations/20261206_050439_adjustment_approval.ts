import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`adjustments\` ADD \`status\` text DEFAULT 'posted';`)
  await db.run(sql`ALTER TABLE \`adjustments\` ADD \`decision_note\` text;`)
  await db.run(sql`ALTER TABLE \`adjustments\` ADD \`approved_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`adjustments\` ADD \`decided_at\` text;`)
  await db.run(sql`CREATE INDEX \`adjustments_approved_by_idx\` ON \`adjustments\` (\`approved_by_id\`);`)
  await db.run(sql`ALTER TABLE \`_adjustments_v\` ADD \`version_status\` text DEFAULT 'posted';`)
  await db.run(sql`ALTER TABLE \`_adjustments_v\` ADD \`version_decision_note\` text;`)
  await db.run(sql`ALTER TABLE \`_adjustments_v\` ADD \`version_approved_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`_adjustments_v\` ADD \`version_decided_at\` text;`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_approved_by_idx\` ON \`_adjustments_v\` (\`version_approved_by_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_adjustments\` (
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
  await db.run(sql`INSERT INTO \`__new_adjustments\`("id", "account_id", "kind", "direction", "amount_kwacha", "reason", "related_reference", "transaction_id", "created_by_id", "updated_at", "created_at") SELECT "id", "account_id", "kind", "direction", "amount_kwacha", "reason", "related_reference", "transaction_id", "created_by_id", "updated_at", "created_at" FROM \`adjustments\`;`)
  await db.run(sql`DROP TABLE \`adjustments\`;`)
  await db.run(sql`ALTER TABLE \`__new_adjustments\` RENAME TO \`adjustments\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`adjustments_account_idx\` ON \`adjustments\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_transaction_idx\` ON \`adjustments\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_created_by_idx\` ON \`adjustments\` (\`created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_updated_at_idx\` ON \`adjustments\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`adjustments_created_at_idx\` ON \`adjustments\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`__new__adjustments_v\` (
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
  await db.run(sql`INSERT INTO \`__new__adjustments_v\`("id", "parent_id", "version_account_id", "version_kind", "version_direction", "version_amount_kwacha", "version_reason", "version_related_reference", "version_transaction_id", "version_created_by_id", "version_updated_at", "version_created_at", "created_at", "updated_at") SELECT "id", "parent_id", "version_account_id", "version_kind", "version_direction", "version_amount_kwacha", "version_reason", "version_related_reference", "version_transaction_id", "version_created_by_id", "version_updated_at", "version_created_at", "created_at", "updated_at" FROM \`_adjustments_v\`;`)
  await db.run(sql`DROP TABLE \`_adjustments_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__adjustments_v\` RENAME TO \`_adjustments_v\`;`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_parent_idx\` ON \`_adjustments_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_account_idx\` ON \`_adjustments_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_transaction_idx\` ON \`_adjustments_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_created_by_idx\` ON \`_adjustments_v\` (\`version_created_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_updated_at_idx\` ON \`_adjustments_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_version_version_created_at_idx\` ON \`_adjustments_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_created_at_idx\` ON \`_adjustments_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_adjustments_v_updated_at_idx\` ON \`_adjustments_v\` (\`updated_at\`);`)
}
