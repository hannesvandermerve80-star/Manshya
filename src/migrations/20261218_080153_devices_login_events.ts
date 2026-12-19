import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Devices and sign-in events (account takeover protection): the devices and login_events tables and their version and
 * relationship tables. Additive only; no money moves. Existing customers have no devices yet: the first device each
 * signs in from after this release is trusted, later ones are new until confirmed or a day old. Atomic. Rolling back
 * is refused once any sign-in has been recorded: it is a security audit trail.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT devices;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT devices;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT devices;`); await db.run(sql`RELEASE SAVEPOINT devices;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => ((await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n ?? 0) > 0

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => { if (!(await tableExists(db, 'devices'))) await upStatements(db) })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const n = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`login_events\`;`))[0]?.n ?? 0
  if (n > 0) throw new Error('Refusing to roll back: sign-in records exist. Roll forward with a fix instead.')
  await atomically(db, () => downStatements(db))
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`CREATE TABLE \`devices\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`user_id\` integer NOT NULL,
  	\`id_hash\` text NOT NULL,
  	\`label\` text,
  	\`status\` text DEFAULT 'new',
  	\`trusted_by\` text,
  	\`trusted_at\` text,
  	\`revoked_at\` text,
  	\`first_seen_at\` text,
  	\`last_seen_at\` text,
  	\`first_ip\` text,
  	\`last_ip\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`devices_user_idx\` ON \`devices\` (\`user_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`devices_id_hash_idx\` ON \`devices\` (\`id_hash\`);`)
  await db.run(sql`CREATE INDEX \`devices_status_idx\` ON \`devices\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`devices_first_seen_at_idx\` ON \`devices\` (\`first_seen_at\`);`)
  await db.run(sql`CREATE INDEX \`devices_last_seen_at_idx\` ON \`devices\` (\`last_seen_at\`);`)
  await db.run(sql`CREATE INDEX \`devices_updated_at_idx\` ON \`devices\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`devices_created_at_idx\` ON \`devices\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`devices_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`devices\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`devices_rels_order_idx\` ON \`devices_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`devices_rels_parent_idx\` ON \`devices_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`devices_rels_path_idx\` ON \`devices_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`devices_rels_users_id_idx\` ON \`devices_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`devices_rels_admins_id_idx\` ON \`devices_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_devices_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_user_id\` integer NOT NULL,
  	\`version_id_hash\` text NOT NULL,
  	\`version_label\` text,
  	\`version_status\` text DEFAULT 'new',
  	\`version_trusted_by\` text,
  	\`version_trusted_at\` text,
  	\`version_revoked_at\` text,
  	\`version_first_seen_at\` text,
  	\`version_last_seen_at\` text,
  	\`version_first_ip\` text,
  	\`version_last_ip\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`devices\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_devices_v_parent_idx\` ON \`_devices_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_version_version_user_idx\` ON \`_devices_v\` (\`version_user_id\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_version_version_id_hash_idx\` ON \`_devices_v\` (\`version_id_hash\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_version_version_status_idx\` ON \`_devices_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_version_version_first_seen_at_idx\` ON \`_devices_v\` (\`version_first_seen_at\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_version_version_last_seen_at_idx\` ON \`_devices_v\` (\`version_last_seen_at\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_version_version_updated_at_idx\` ON \`_devices_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_version_version_created_at_idx\` ON \`_devices_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_created_at_idx\` ON \`_devices_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_updated_at_idx\` ON \`_devices_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_devices_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_devices_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_devices_v_rels_order_idx\` ON \`_devices_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_rels_parent_idx\` ON \`_devices_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_rels_path_idx\` ON \`_devices_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_rels_users_id_idx\` ON \`_devices_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`_devices_v_rels_admins_id_idx\` ON \`_devices_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`login_events\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`user_id\` integer,
  	\`email_hash\` text,
  	\`outcome\` text NOT NULL,
  	\`new_device\` integer DEFAULT false,
  	\`device_id\` integer,
  	\`label\` text,
  	\`ip\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`device_id\`) REFERENCES \`devices\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`login_events_user_idx\` ON \`login_events\` (\`user_id\`);`)
  await db.run(sql`CREATE INDEX \`login_events_email_hash_idx\` ON \`login_events\` (\`email_hash\`);`)
  await db.run(sql`CREATE INDEX \`login_events_outcome_idx\` ON \`login_events\` (\`outcome\`);`)
  await db.run(sql`CREATE INDEX \`login_events_new_device_idx\` ON \`login_events\` (\`new_device\`);`)
  await db.run(sql`CREATE INDEX \`login_events_device_idx\` ON \`login_events\` (\`device_id\`);`)
  await db.run(sql`CREATE INDEX \`login_events_updated_at_idx\` ON \`login_events\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`login_events_created_at_idx\` ON \`login_events\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`login_events_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`login_events\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`login_events_rels_order_idx\` ON \`login_events_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`login_events_rels_parent_idx\` ON \`login_events_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`login_events_rels_path_idx\` ON \`login_events_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`login_events_rels_users_id_idx\` ON \`login_events_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`login_events_rels_admins_id_idx\` ON \`login_events_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_login_events_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_user_id\` integer,
  	\`version_email_hash\` text,
  	\`version_outcome\` text NOT NULL,
  	\`version_new_device\` integer DEFAULT false,
  	\`version_device_id\` integer,
  	\`version_label\` text,
  	\`version_ip\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`login_events\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_device_id\`) REFERENCES \`devices\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_login_events_v_parent_idx\` ON \`_login_events_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_version_version_user_idx\` ON \`_login_events_v\` (\`version_user_id\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_version_version_email_hash_idx\` ON \`_login_events_v\` (\`version_email_hash\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_version_version_outcome_idx\` ON \`_login_events_v\` (\`version_outcome\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_version_version_new_device_idx\` ON \`_login_events_v\` (\`version_new_device\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_version_version_device_idx\` ON \`_login_events_v\` (\`version_device_id\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_version_version_updated_at_idx\` ON \`_login_events_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_version_version_created_at_idx\` ON \`_login_events_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_created_at_idx\` ON \`_login_events_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_updated_at_idx\` ON \`_login_events_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_login_events_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_login_events_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_login_events_v_rels_order_idx\` ON \`_login_events_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_rels_parent_idx\` ON \`_login_events_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_rels_path_idx\` ON \`_login_events_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_rels_users_id_idx\` ON \`_login_events_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`_login_events_v_rels_admins_id_idx\` ON \`_login_events_v_rels\` (\`admins_id\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`devices_id\` integer REFERENCES devices(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`login_events_id\` integer REFERENCES login_events(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_devices_id_idx\` ON \`payload_locked_documents_rels\` (\`devices_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_login_events_id_idx\` ON \`payload_locked_documents_rels\` (\`login_events_id\`);`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`accounts_id\` integer,
  	\`transactions_id\` integer,
  	\`deposits_id\` integer,
  	\`commitment_fees_id\` integer,
  	\`withdrawal_requests_id\` integer,
  	\`bill_payments_id\` integer,
  	\`cards_id\` integer,
  	\`cash_out_codes_id\` integer,
  	\`holds_id\` integer,
  	\`card_transactions_id\` integer,
  	\`gateway_messages_id\` integer,
  	\`adjustments_id\` integer,
  	\`risk_flags_id\` integer,
  	\`scheduled_transfers_id\` integer,
  	\`loan_applications_id\` integer,
  	\`sanctions_entries_id\` integer,
  	\`screening_hits_id\` integer,
  	\`compliance_log_id\` integer,
  	\`account_restrictions_id\` integer,
  	\`kyc_reviews_id\` integer,
  	\`teller_drawers_id\` integer,
  	\`teller_transactions_id\` integer,
  	\`atms_id\` integer,
  	\`atm_transactions_id\` integer,
  	\`atm_sessions_id\` integer,
  	\`atm_cash_events_id\` integer,
  	\`users_id\` integer,
  	\`applications_id\` integer,
  	\`application_documents_id\` integer,
  	\`support_requests_id\` integer,
  	\`notifications_id\` integer,
  	\`beneficiaries_id\` integer,
  	\`gl_accounts_id\` integer,
  	\`journal_entries_id\` integer,
  	\`fx_rates_id\` integer,
  	\`leaders_id\` integer,
  	\`vacancies_id\` integer,
  	\`job_applications_id\` integer,
  	\`job_application_documents_id\` integer,
  	\`careers_audit_id\` integer,
  	\`admins_id\` integer,
  	\`media_id\` integer,
  	\`folders_id\` integer,
  	\`tags_id\` integer,
  	\`otp_challenges_id\` integer,
  	\`whatsapp_sessions_id\` integer,
  	\`push_subscriptions_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`accounts_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`transactions_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`deposits_id\`) REFERENCES \`deposits\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`commitment_fees_id\`) REFERENCES \`commitment_fees\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`withdrawal_requests_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`bill_payments_id\`) REFERENCES \`bill_payments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`cards_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`cash_out_codes_id\`) REFERENCES \`cash_out_codes\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`holds_id\`) REFERENCES \`holds\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`card_transactions_id\`) REFERENCES \`card_transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`gateway_messages_id\`) REFERENCES \`gateway_messages\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`adjustments_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`risk_flags_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`scheduled_transfers_id\`) REFERENCES \`scheduled_transfers\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`loan_applications_id\`) REFERENCES \`loan_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`sanctions_entries_id\`) REFERENCES \`sanctions_entries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`screening_hits_id\`) REFERENCES \`screening_hits\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`compliance_log_id\`) REFERENCES \`compliance_log\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`account_restrictions_id\`) REFERENCES \`account_restrictions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`kyc_reviews_id\`) REFERENCES \`kyc_reviews\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`teller_drawers_id\`) REFERENCES \`teller_drawers\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`teller_transactions_id\`) REFERENCES \`teller_transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atms_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atm_transactions_id\`) REFERENCES \`atm_transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atm_sessions_id\`) REFERENCES \`atm_sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atm_cash_events_id\`) REFERENCES \`atm_cash_events\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`applications_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`application_documents_id\`) REFERENCES \`application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`support_requests_id\`) REFERENCES \`support_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`notifications_id\`) REFERENCES \`notifications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`beneficiaries_id\`) REFERENCES \`beneficiaries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`gl_accounts_id\`) REFERENCES \`gl_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`journal_entries_id\`) REFERENCES \`journal_entries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`fx_rates_id\`) REFERENCES \`fx_rates\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`leaders_id\`) REFERENCES \`leaders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`vacancies_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_applications_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`job_application_documents_id\`) REFERENCES \`job_application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`careers_audit_id\`) REFERENCES \`careers_audit\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`folders_id\`) REFERENCES \`folders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tags_id\`) REFERENCES \`tags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`otp_challenges_id\`) REFERENCES \`otp_challenges\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`whatsapp_sessions_id\`) REFERENCES \`whatsapp_sessions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`push_subscriptions_id\`) REFERENCES \`push_subscriptions\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "account_restrictions_id", "kyc_reviews_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "fx_rates_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id") SELECT "id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "account_restrictions_id", "kyc_reviews_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "fx_rates_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_deposits_id_idx\` ON \`payload_locked_documents_rels\` (\`deposits_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_commitment_fees_id_idx\` ON \`payload_locked_documents_rels\` (\`commitment_fees_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_withdrawal_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`withdrawal_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_bill_payments_id_idx\` ON \`payload_locked_documents_rels\` (\`bill_payments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cards_id_idx\` ON \`payload_locked_documents_rels\` (\`cards_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cash_out_codes_id_idx\` ON \`payload_locked_documents_rels\` (\`cash_out_codes_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_holds_id_idx\` ON \`payload_locked_documents_rels\` (\`holds_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_card_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`card_transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_gateway_messages_id_idx\` ON \`payload_locked_documents_rels\` (\`gateway_messages_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_adjustments_id_idx\` ON \`payload_locked_documents_rels\` (\`adjustments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_risk_flags_id_idx\` ON \`payload_locked_documents_rels\` (\`risk_flags_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_scheduled_transfers_id_idx\` ON \`payload_locked_documents_rels\` (\`scheduled_transfers_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_loan_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`loan_applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_sanctions_entries_id_idx\` ON \`payload_locked_documents_rels\` (\`sanctions_entries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_screening_hits_id_idx\` ON \`payload_locked_documents_rels\` (\`screening_hits_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_compliance_log_id_idx\` ON \`payload_locked_documents_rels\` (\`compliance_log_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_account_restrictions_id_idx\` ON \`payload_locked_documents_rels\` (\`account_restrictions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_kyc_reviews_id_idx\` ON \`payload_locked_documents_rels\` (\`kyc_reviews_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_teller_drawers_id_idx\` ON \`payload_locked_documents_rels\` (\`teller_drawers_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_teller_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`teller_transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atms_id_idx\` ON \`payload_locked_documents_rels\` (\`atms_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_sessions_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_sessions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_cash_events_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_cash_events_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_application_documents_id_idx\` ON \`payload_locked_documents_rels\` (\`application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_support_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`support_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_notifications_id_idx\` ON \`payload_locked_documents_rels\` (\`notifications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_beneficiaries_id_idx\` ON \`payload_locked_documents_rels\` (\`beneficiaries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_gl_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`gl_accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_journal_entries_id_idx\` ON \`payload_locked_documents_rels\` (\`journal_entries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_fx_rates_id_idx\` ON \`payload_locked_documents_rels\` (\`fx_rates_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_leaders_id_idx\` ON \`payload_locked_documents_rels\` (\`leaders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_vacancies_id_idx\` ON \`payload_locked_documents_rels\` (\`vacancies_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`job_applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_application_documents__idx\` ON \`payload_locked_documents_rels\` (\`job_application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_careers_audit_id_idx\` ON \`payload_locked_documents_rels\` (\`careers_audit_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_admins_id_idx\` ON \`payload_locked_documents_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_media_id_idx\` ON \`payload_locked_documents_rels\` (\`media_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_folders_id_idx\` ON \`payload_locked_documents_rels\` (\`folders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_tags_id_idx\` ON \`payload_locked_documents_rels\` (\`tags_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_otp_challenges_id_idx\` ON \`payload_locked_documents_rels\` (\`otp_challenges_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_whatsapp_sessions_id_idx\` ON \`payload_locked_documents_rels\` (\`whatsapp_sessions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_push_subscriptions_id_idx\` ON \`payload_locked_documents_rels\` (\`push_subscriptions_id\`);`)
  // The collections' own tables go last: dropping one while the locked-documents table still references it fails.
  await db.run(sql`DROP TABLE \`devices\`;`)
  await db.run(sql`DROP TABLE \`devices_rels\`;`)
  await db.run(sql`DROP TABLE \`_devices_v\`;`)
  await db.run(sql`DROP TABLE \`_devices_v_rels\`;`)
  await db.run(sql`DROP TABLE \`login_events\`;`)
  await db.run(sql`DROP TABLE \`login_events_rels\`;`)
  await db.run(sql`DROP TABLE \`_login_events_v\`;`)
  await db.run(sql`DROP TABLE \`_login_events_v_rels\`;`)
}
