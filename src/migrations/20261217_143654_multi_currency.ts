import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Multi-currency (ZAR and ZMW) and jurisdictions (ZA and ZM).
 * - journal_entries.currency (every journal is in one currency): existing journals become ZMW.
 * - accounts.currency was already stored as text: indexed, and any empty value set to ZMW.
 * - users.jurisdiction: existing customers become ZM.
 * - transactions.fx_*: the rate, amounts and fee kept on both legs of a transfer between currencies.
 * - fx_rates: customer exchange rates proposed by one treasury officer and approved by another.
 *
 * No amount or balance changes: every existing record keeps its meaning (kwacha, Zambia). Atomic: it commits whole or
 * not at all, and a retry after a failure starts clean. Rolling back is refused once any rand account, rand journal,
 * South African customer, exchange rate or conversion exists: roll forward with a fix instead.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT multi_currency;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT multi_currency;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT multi_currency;`); await db.run(sql`RELEASE SAVEPOINT multi_currency;`) }
    throw error
  }
}
const count = async (db: Db, query: ReturnType<typeof sql>) => (await db.all<{ n: number }>(query))[0]?.n ?? 0
const tableExists = (db: Db, name: string) => count(db, sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`).then(n => n > 0)

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    // Already applied (a retry after the migration committed): only make sure no record is left without a value.
    if (!(await tableExists(db, 'fx_rates'))) await upStatements(db)
    await db.run(sql`UPDATE \`accounts\` SET \`currency\` = 'ZMW' WHERE \`currency\` IS NULL OR \`currency\` NOT IN ('ZMW', 'ZAR');`)
    await db.run(sql`UPDATE \`users\` SET \`jurisdiction\` = 'ZM' WHERE \`jurisdiction\` IS NULL OR \`jurisdiction\` NOT IN ('ZM', 'ZA');`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const inUse = (await count(db, sql`SELECT COUNT(*) AS n FROM \`accounts\` WHERE \`currency\` = 'ZAR';`))
    + (await count(db, sql`SELECT COUNT(*) AS n FROM \`journal_entries\` WHERE \`currency\` <> 'ZMW';`))
    + (await count(db, sql`SELECT COUNT(*) AS n FROM \`users\` WHERE \`jurisdiction\` = 'ZA';`))
    + (await count(db, sql`SELECT COUNT(*) AS n FROM \`fx_rates\`;`))
    + (await count(db, sql`SELECT COUNT(*) AS n FROM \`transactions\` WHERE \`fx_rate\` IS NOT NULL;`))
  if (inUse > 0) throw new Error('Refusing to roll back: rand accounts, rand journals, South African customers, exchange rates or conversions exist. Roll forward with a fix instead.')
  await downStatements(db)
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`CREATE TABLE \`fx_rates\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text,
  	\`from\` text NOT NULL,
  	\`to\` text NOT NULL,
  	\`rate\` text NOT NULL,
  	\`fee_bps\` numeric DEFAULT 0 NOT NULL,
  	\`fee_minimum_major\` numeric DEFAULT 0,
  	\`fee_minimum\` numeric,
  	\`source\` text NOT NULL,
  	\`status\` text DEFAULT 'proposed',
  	\`decision_note\` text,
  	\`proposed_by_id\` integer,
  	\`decided_by_id\` integer,
  	\`decided_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`proposed_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`fx_rates_reference_idx\` ON \`fx_rates\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_from_idx\` ON \`fx_rates\` (\`from\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_to_idx\` ON \`fx_rates\` (\`to\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_status_idx\` ON \`fx_rates\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_proposed_by_idx\` ON \`fx_rates\` (\`proposed_by_id\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_decided_by_idx\` ON \`fx_rates\` (\`decided_by_id\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_decided_at_idx\` ON \`fx_rates\` (\`decided_at\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_updated_at_idx\` ON \`fx_rates\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_created_at_idx\` ON \`fx_rates\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`fx_rates_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`fx_rates\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`fx_rates_rels_order_idx\` ON \`fx_rates_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_rels_parent_idx\` ON \`fx_rates_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_rels_path_idx\` ON \`fx_rates_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_rels_users_id_idx\` ON \`fx_rates_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`fx_rates_rels_admins_id_idx\` ON \`fx_rates_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_fx_rates_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text,
  	\`version_from\` text NOT NULL,
  	\`version_to\` text NOT NULL,
  	\`version_rate\` text NOT NULL,
  	\`version_fee_bps\` numeric DEFAULT 0 NOT NULL,
  	\`version_fee_minimum_major\` numeric DEFAULT 0,
  	\`version_fee_minimum\` numeric,
  	\`version_source\` text NOT NULL,
  	\`version_status\` text DEFAULT 'proposed',
  	\`version_decision_note\` text,
  	\`version_proposed_by_id\` integer,
  	\`version_decided_by_id\` integer,
  	\`version_decided_at\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`fx_rates\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_proposed_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_decided_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_parent_idx\` ON \`_fx_rates_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_reference_idx\` ON \`_fx_rates_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_from_idx\` ON \`_fx_rates_v\` (\`version_from\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_to_idx\` ON \`_fx_rates_v\` (\`version_to\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_status_idx\` ON \`_fx_rates_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_proposed_by_idx\` ON \`_fx_rates_v\` (\`version_proposed_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_decided_by_idx\` ON \`_fx_rates_v\` (\`version_decided_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_decided_at_idx\` ON \`_fx_rates_v\` (\`version_decided_at\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_updated_at_idx\` ON \`_fx_rates_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_version_version_created_at_idx\` ON \`_fx_rates_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_created_at_idx\` ON \`_fx_rates_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_updated_at_idx\` ON \`_fx_rates_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_fx_rates_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_fx_rates_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_rels_order_idx\` ON \`_fx_rates_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_rels_parent_idx\` ON \`_fx_rates_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_rels_path_idx\` ON \`_fx_rates_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_rels_users_id_idx\` ON \`_fx_rates_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`_fx_rates_v_rels_admins_id_idx\` ON \`_fx_rates_v_rels\` (\`admins_id\`);`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`fx_rate\` text;`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`fx_rate_reference\` text;`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`fx_sent_amount\` numeric;`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`fx_sent_currency\` text;`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`fx_fee\` numeric;`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`fx_received_amount\` numeric;`)
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`fx_received_currency\` text;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_fx_rate\` text;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_fx_rate_reference\` text;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_fx_sent_amount\` numeric;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_fx_sent_currency\` text;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_fx_fee\` numeric;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_fx_received_amount\` numeric;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_fx_received_currency\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`jurisdiction\` text DEFAULT 'ZM';`)
  await db.run(sql`CREATE INDEX \`users_jurisdiction_idx\` ON \`users\` (\`jurisdiction\`);`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_jurisdiction\` text DEFAULT 'ZM';`)
  await db.run(sql`CREATE INDEX \`_users_v_version_version_jurisdiction_idx\` ON \`_users_v\` (\`version_jurisdiction\`);`)
  await db.run(sql`ALTER TABLE \`journal_entries\` ADD \`currency\` text DEFAULT 'ZMW' NOT NULL;`)
  await db.run(sql`CREATE INDEX \`journal_entries_currency_idx\` ON \`journal_entries\` (\`currency\`);`)
  await db.run(sql`ALTER TABLE \`_journal_entries_v\` ADD \`version_currency\` text DEFAULT 'ZMW' NOT NULL;`)
  await db.run(sql`CREATE INDEX \`_journal_entries_v_version_version_currency_idx\` ON \`_journal_entries_v\` (\`version_currency\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`fx_rates_id\` integer REFERENCES fx_rates(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_fx_rates_id_idx\` ON \`payload_locked_documents_rels\` (\`fx_rates_id\`);`)
  await db.run(sql`CREATE INDEX \`accounts_currency_idx\` ON \`accounts\` (\`currency\`);`)
  await db.run(sql`CREATE INDEX \`_accounts_v_version_version_currency_idx\` ON \`_accounts_v\` (\`version_currency\`);`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`DROP TABLE \`fx_rates\`;`)
  await db.run(sql`DROP TABLE \`fx_rates_rels\`;`)
  await db.run(sql`DROP TABLE \`_fx_rates_v\`;`)
  await db.run(sql`DROP TABLE \`_fx_rates_v_rels\`;`)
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
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id") SELECT "id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`DROP INDEX \`accounts_currency_idx\`;`)
  await db.run(sql`DROP INDEX \`_accounts_v_version_version_currency_idx\`;`)
  await db.run(sql`DROP INDEX \`users_jurisdiction_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`jurisdiction\`;`)
  await db.run(sql`DROP INDEX \`_users_v_version_version_jurisdiction_idx\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_jurisdiction\`;`)
  await db.run(sql`DROP INDEX \`journal_entries_currency_idx\`;`)
  await db.run(sql`ALTER TABLE \`journal_entries\` DROP COLUMN \`currency\`;`)
  await db.run(sql`DROP INDEX \`_journal_entries_v_version_version_currency_idx\`;`)
  await db.run(sql`ALTER TABLE \`_journal_entries_v\` DROP COLUMN \`version_currency\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`fx_rate\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`fx_rate_reference\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`fx_sent_amount\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`fx_sent_currency\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`fx_fee\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`fx_received_amount\`;`)
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`fx_received_currency\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_fx_rate\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_fx_rate_reference\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_fx_sent_amount\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_fx_sent_currency\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_fx_fee\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_fx_received_amount\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_fx_received_currency\`;`)
}
