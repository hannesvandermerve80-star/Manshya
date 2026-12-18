import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Multi-currency ATM withdrawals (step 3): ATMs get a country (default Zambia, so every existing machine keeps paying
 * kwacha as before), a new ATM cash quotes table (rate, fees and total the customer approved; used once), and ATM
 * transactions gain the banknote currency and amount, the quote and the fees. Additive: no balance or note changes.
 *
 * Atomic. Rolling back is refused once a withdrawal from a quote exists (its record would lose the currency it paid).
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT atm_fx_withdraw;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT atm_fx_withdraw;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT atm_fx_withdraw;`); await db.run(sql`RELEASE SAVEPOINT atm_fx_withdraw;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => ((await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n ?? 0) > 0

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => { if (!(await tableExists(db, 'atm_quotes'))) await upStatements(db) })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const used = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`atm_transactions\` WHERE \`quote\` IS NOT NULL;`))[0]?.n ?? 0
  if (used > 0) throw new Error('Refusing to roll back: ATM withdrawals from cash quotes exist. Roll forward with a fix instead.')
  await atomically(db, () => downStatements(db))
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`CREATE TABLE \`atm_quotes\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text NOT NULL,
  	\`terminal_id\` integer NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`country\` text NOT NULL,
  	\`cash_currency\` text NOT NULL,
  	\`account_currency\` text NOT NULL,
  	\`cash_amount\` numeric NOT NULL,
  	\`notes\` text NOT NULL,
  	\`rate\` text,
  	\`inverse_rate\` text,
  	\`cost\` numeric NOT NULL,
  	\`fx_fee\` numeric DEFAULT 0 NOT NULL,
  	\`atm_fee\` numeric DEFAULT 0 NOT NULL,
  	\`debit_amount\` numeric NOT NULL,
  	\`converted\` integer DEFAULT false,
  	\`rate_reference\` text,
  	\`fee_reference\` text,
  	\`expires_at\` text NOT NULL,
  	\`status\` text DEFAULT 'open' NOT NULL,
  	\`transaction\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`terminal_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`atm_quotes_reference_idx\` ON \`atm_quotes\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_terminal_idx\` ON \`atm_quotes\` (\`terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_account_idx\` ON \`atm_quotes\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_owner_idx\` ON \`atm_quotes\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_expires_at_idx\` ON \`atm_quotes\` (\`expires_at\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_status_idx\` ON \`atm_quotes\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_transaction_idx\` ON \`atm_quotes\` (\`transaction\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_updated_at_idx\` ON \`atm_quotes\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_created_at_idx\` ON \`atm_quotes\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`atm_quotes_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_quotes\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atm_quotes_rels_order_idx\` ON \`atm_quotes_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_rels_parent_idx\` ON \`atm_quotes_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_rels_path_idx\` ON \`atm_quotes_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_rels_users_id_idx\` ON \`atm_quotes_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`atm_quotes_rels_admins_id_idx\` ON \`atm_quotes_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_atm_quotes_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text NOT NULL,
  	\`version_terminal_id\` integer NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_country\` text NOT NULL,
  	\`version_cash_currency\` text NOT NULL,
  	\`version_account_currency\` text NOT NULL,
  	\`version_cash_amount\` numeric NOT NULL,
  	\`version_notes\` text NOT NULL,
  	\`version_rate\` text,
  	\`version_inverse_rate\` text,
  	\`version_cost\` numeric NOT NULL,
  	\`version_fx_fee\` numeric DEFAULT 0 NOT NULL,
  	\`version_atm_fee\` numeric DEFAULT 0 NOT NULL,
  	\`version_debit_amount\` numeric NOT NULL,
  	\`version_converted\` integer DEFAULT false,
  	\`version_rate_reference\` text,
  	\`version_fee_reference\` text,
  	\`version_expires_at\` text NOT NULL,
  	\`version_status\` text DEFAULT 'open' NOT NULL,
  	\`version_transaction\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atm_quotes\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_terminal_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_parent_idx\` ON \`_atm_quotes_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_reference_idx\` ON \`_atm_quotes_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_terminal_idx\` ON \`_atm_quotes_v\` (\`version_terminal_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_account_idx\` ON \`_atm_quotes_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_owner_idx\` ON \`_atm_quotes_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_expires_at_idx\` ON \`_atm_quotes_v\` (\`version_expires_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_status_idx\` ON \`_atm_quotes_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_transaction_idx\` ON \`_atm_quotes_v\` (\`version_transaction\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_updated_at_idx\` ON \`_atm_quotes_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_version_version_created_at_idx\` ON \`_atm_quotes_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_created_at_idx\` ON \`_atm_quotes_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_updated_at_idx\` ON \`_atm_quotes_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_atm_quotes_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_atm_quotes_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_rels_order_idx\` ON \`_atm_quotes_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_rels_parent_idx\` ON \`_atm_quotes_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_rels_path_idx\` ON \`_atm_quotes_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_rels_users_id_idx\` ON \`_atm_quotes_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`_atm_quotes_v_rels_admins_id_idx\` ON \`_atm_quotes_v_rels\` (\`admins_id\`);`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`country\` text DEFAULT 'ZM' NOT NULL;`)
  await db.run(sql`CREATE INDEX \`atms_country_idx\` ON \`atms\` (\`country\`);`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_country\` text DEFAULT 'ZM' NOT NULL;`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_version_country_idx\` ON \`_atms_v\` (\`version_country\`);`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` ADD \`cash_currency\` text;`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` ADD \`cash_amount\` numeric;`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` ADD \`quote\` text;`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` ADD \`fees\` text;`)
  await db.run(sql`CREATE INDEX \`atm_transactions_quote_idx\` ON \`atm_transactions\` (\`quote\`);`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` ADD \`version_cash_currency\` text;`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` ADD \`version_cash_amount\` numeric;`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` ADD \`version_quote\` text;`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` ADD \`version_fees\` text;`)
  await db.run(sql`CREATE INDEX \`_atm_transactions_v_version_version_quote_idx\` ON \`_atm_transactions_v\` (\`version_quote\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`atm_quotes_id\` integer REFERENCES atm_quotes(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_quotes_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_quotes_id\`);`)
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
  	\`cash_currency_permissions_id\` integer,
  	\`users_id\` integer,
  	\`applications_id\` integer,
  	\`application_documents_id\` integer,
  	\`support_requests_id\` integer,
  	\`notifications_id\` integer,
  	\`beneficiaries_id\` integer,
  	\`gl_accounts_id\` integer,
  	\`journal_entries_id\` integer,
  	\`fx_rates_id\` integer,
  	\`atm_fees_id\` integer,
  	\`devices_id\` integer,
  	\`login_events_id\` integer,
  	\`staff_security_events_id\` integer,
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
  	FOREIGN KEY (\`cash_currency_permissions_id\`) REFERENCES \`cash_currency_permissions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`applications_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`application_documents_id\`) REFERENCES \`application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`support_requests_id\`) REFERENCES \`support_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`notifications_id\`) REFERENCES \`notifications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`beneficiaries_id\`) REFERENCES \`beneficiaries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`gl_accounts_id\`) REFERENCES \`gl_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`journal_entries_id\`) REFERENCES \`journal_entries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`fx_rates_id\`) REFERENCES \`fx_rates\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`atm_fees_id\`) REFERENCES \`atm_fees\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`devices_id\`) REFERENCES \`devices\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`login_events_id\`) REFERENCES \`login_events\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`staff_security_events_id\`) REFERENCES \`staff_security_events\`(\`id\`) ON UPDATE no action ON DELETE cascade,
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
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "account_restrictions_id", "kyc_reviews_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "cash_currency_permissions_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "fx_rates_id", "atm_fees_id", "devices_id", "login_events_id", "staff_security_events_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id") SELECT "id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "account_restrictions_id", "kyc_reviews_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "cash_currency_permissions_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "fx_rates_id", "atm_fees_id", "devices_id", "login_events_id", "staff_security_events_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id" FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cash_currency_permissions__idx\` ON \`payload_locked_documents_rels\` (\`cash_currency_permissions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_application_documents_id_idx\` ON \`payload_locked_documents_rels\` (\`application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_support_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`support_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_notifications_id_idx\` ON \`payload_locked_documents_rels\` (\`notifications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_beneficiaries_id_idx\` ON \`payload_locked_documents_rels\` (\`beneficiaries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_gl_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`gl_accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_journal_entries_id_idx\` ON \`payload_locked_documents_rels\` (\`journal_entries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_fx_rates_id_idx\` ON \`payload_locked_documents_rels\` (\`fx_rates_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_atm_fees_id_idx\` ON \`payload_locked_documents_rels\` (\`atm_fees_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_devices_id_idx\` ON \`payload_locked_documents_rels\` (\`devices_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_login_events_id_idx\` ON \`payload_locked_documents_rels\` (\`login_events_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_staff_security_events_id_idx\` ON \`payload_locked_documents_rels\` (\`staff_security_events_id\`);`)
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
  await db.run(sql`DROP INDEX \`atms_country_idx\`;`)
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`country\`;`)
  await db.run(sql`DROP INDEX \`_atms_v_version_version_country_idx\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_country\`;`)
  await db.run(sql`DROP INDEX \`atm_transactions_quote_idx\`;`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` DROP COLUMN \`cash_currency\`;`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` DROP COLUMN \`cash_amount\`;`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` DROP COLUMN \`quote\`;`)
  await db.run(sql`ALTER TABLE \`atm_transactions\` DROP COLUMN \`fees\`;`)
  await db.run(sql`DROP INDEX \`_atm_transactions_v_version_version_quote_idx\`;`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` DROP COLUMN \`version_cash_currency\`;`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` DROP COLUMN \`version_cash_amount\`;`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` DROP COLUMN \`version_quote\`;`)
  await db.run(sql`ALTER TABLE \`_atm_transactions_v\` DROP COLUMN \`version_fees\`;`)
  // The collections' own tables go last: dropping one while the locked-documents table still references it fails.
  await db.run(sql`DROP TABLE \`atm_quotes\`;`)
  await db.run(sql`DROP TABLE \`atm_quotes_rels\`;`)
  await db.run(sql`DROP TABLE \`_atm_quotes_v\`;`)
  await db.run(sql`DROP TABLE \`_atm_quotes_v_rels\`;`)
}
