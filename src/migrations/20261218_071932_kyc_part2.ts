import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'
import { nextReviewDue } from '../lib/kyc'

/**
 * KYC part 2: beneficial owners on applications, staff verification of application documents (status, document date,
 * who and when), customers' risk rating and next periodic review date, and the kyc_reviews table.
 * Existing customers get their onboarding risk rating (low when none was recorded) and a first review date from their
 * approval; a date already past becomes today, so they show as due. Existing documents start as not yet checked.
 * No money moves. Atomic. Rolling back is refused once any KYC review, verified document or beneficial owner exists.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT kyc_part2;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT kyc_part2;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT kyc_part2;`); await db.run(sql`RELEASE SAVEPOINT kyc_part2;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => ((await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n ?? 0) > 0
const count = async (db: Db, q: ReturnType<typeof sql>) => (await db.all<{ n: number }>(q))[0]?.n ?? 0

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    if (!(await tableExists(db, 'kyc_reviews'))) await upStatements(db)
    const customers = await db.all<{ id: number; rating: string | null; approved: string | null }>(sql`SELECT u.id AS id, a.risk_rating AS rating, a.updated_at AS approved FROM \`users\` u JOIN \`applications\` a ON a.owner_id = u.id WHERE a.status = 'approved' AND u.kyc_review_due IS NULL;`)
    const today = new Date().toISOString().slice(0, 10)
    for (const c of customers) {
      const rating = c.rating ?? 'low'
      const due = nextReviewDue(rating, c.approved ? new Date(c.approved) : new Date())
      await db.run(sql`UPDATE \`users\` SET \`risk_rating\` = COALESCE(\`risk_rating\`, ${rating}), \`kyc_review_due\` = ${due < today ? today : due} WHERE \`id\` = ${c.id};`)
    }
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const n = (await count(db, sql`SELECT COUNT(*) AS n FROM \`kyc_reviews\`;`)) + (await count(db, sql`SELECT COUNT(*) AS n FROM \`application_documents\` WHERE \`verification_status\` <> 'pending';`)) + (await count(db, sql`SELECT COUNT(*) AS n FROM \`applications_beneficial_owners\`;`))
  if (n > 0) throw new Error('Refusing to roll back: KYC reviews, verified documents or beneficial owners exist. Roll forward with a fix instead.')
  await atomically(db, () => downStatements(db))
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`CREATE TABLE \`kyc_reviews\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`customer_id\` integer NOT NULL,
  	\`outcome\` text NOT NULL,
  	\`new_rating\` text,
  	\`notes\` text NOT NULL,
  	\`previous_rating\` text,
  	\`next_due\` text,
  	\`reviewed_by_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`customer_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`reviewed_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`kyc_reviews_customer_idx\` ON \`kyc_reviews\` (\`customer_id\`);`)
  await db.run(sql`CREATE INDEX \`kyc_reviews_reviewed_by_idx\` ON \`kyc_reviews\` (\`reviewed_by_id\`);`)
  await db.run(sql`CREATE INDEX \`kyc_reviews_updated_at_idx\` ON \`kyc_reviews\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`kyc_reviews_created_at_idx\` ON \`kyc_reviews\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`kyc_reviews_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`kyc_reviews\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`kyc_reviews_rels_order_idx\` ON \`kyc_reviews_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`kyc_reviews_rels_parent_idx\` ON \`kyc_reviews_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`kyc_reviews_rels_path_idx\` ON \`kyc_reviews_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`kyc_reviews_rels_users_id_idx\` ON \`kyc_reviews_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`kyc_reviews_rels_admins_id_idx\` ON \`kyc_reviews_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_kyc_reviews_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_customer_id\` integer NOT NULL,
  	\`version_outcome\` text NOT NULL,
  	\`version_new_rating\` text,
  	\`version_notes\` text NOT NULL,
  	\`version_previous_rating\` text,
  	\`version_next_due\` text,
  	\`version_reviewed_by_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`kyc_reviews\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_customer_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_reviewed_by_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_parent_idx\` ON \`_kyc_reviews_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_version_version_customer_idx\` ON \`_kyc_reviews_v\` (\`version_customer_id\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_version_version_reviewed_by_idx\` ON \`_kyc_reviews_v\` (\`version_reviewed_by_id\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_version_version_updated_at_idx\` ON \`_kyc_reviews_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_version_version_created_at_idx\` ON \`_kyc_reviews_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_created_at_idx\` ON \`_kyc_reviews_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_updated_at_idx\` ON \`_kyc_reviews_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_kyc_reviews_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_kyc_reviews_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_rels_order_idx\` ON \`_kyc_reviews_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_rels_parent_idx\` ON \`_kyc_reviews_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_rels_path_idx\` ON \`_kyc_reviews_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_rels_users_id_idx\` ON \`_kyc_reviews_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`_kyc_reviews_v_rels_admins_id_idx\` ON \`_kyc_reviews_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`applications_beneficial_owners\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`full_name\` text,
  	\`nationality\` text,
  	\`id_type\` text,
  	\`id_number\` text,
  	\`birth_date\` text,
  	\`ownership_percent\` numeric,
  	\`control\` text,
  	\`politically_exposed\` integer DEFAULT false,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`applications_beneficial_owners_order_idx\` ON \`applications_beneficial_owners\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`applications_beneficial_owners_parent_id_idx\` ON \`applications_beneficial_owners\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_applications_v_version_beneficial_owners\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`full_name\` text,
  	\`nationality\` text,
  	\`id_type\` text,
  	\`id_number\` text,
  	\`birth_date\` text,
  	\`ownership_percent\` numeric,
  	\`control\` text,
  	\`politically_exposed\` integer DEFAULT false,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_applications_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_applications_v_version_beneficial_owners_order_idx\` ON \`_applications_v_version_beneficial_owners\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_beneficial_owners_parent_id_idx\` ON \`_applications_v_version_beneficial_owners\` (\`_parent_id\`);`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`risk_rating\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`kyc_review_due\` text;`)
  await db.run(sql`CREATE INDEX \`users_risk_rating_idx\` ON \`users\` (\`risk_rating\`);`)
  await db.run(sql`CREATE INDEX \`users_kyc_review_due_idx\` ON \`users\` (\`kyc_review_due\`);`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_risk_rating\` text;`)
  await db.run(sql`ALTER TABLE \`_users_v\` ADD \`version_kyc_review_due\` text;`)
  await db.run(sql`CREATE INDEX \`_users_v_version_version_risk_rating_idx\` ON \`_users_v\` (\`version_risk_rating\`);`)
  await db.run(sql`CREATE INDEX \`_users_v_version_version_kyc_review_due_idx\` ON \`_users_v\` (\`version_kyc_review_due\`);`)
  await db.run(sql`ALTER TABLE \`application_documents\` ADD \`verification_status\` text DEFAULT 'pending';`)
  await db.run(sql`ALTER TABLE \`application_documents\` ADD \`document_date\` text;`)
  await db.run(sql`ALTER TABLE \`application_documents\` ADD \`verification_note\` text;`)
  await db.run(sql`ALTER TABLE \`application_documents\` ADD \`verified_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`application_documents\` ADD \`verified_at\` text;`)
  await db.run(sql`CREATE INDEX \`application_documents_verification_status_idx\` ON \`application_documents\` (\`verification_status\`);`)
  await db.run(sql`CREATE INDEX \`application_documents_verified_by_idx\` ON \`application_documents\` (\`verified_by_id\`);`)
  await db.run(sql`ALTER TABLE \`_application_documents_v\` ADD \`version_verification_status\` text DEFAULT 'pending';`)
  await db.run(sql`ALTER TABLE \`_application_documents_v\` ADD \`version_document_date\` text;`)
  await db.run(sql`ALTER TABLE \`_application_documents_v\` ADD \`version_verification_note\` text;`)
  await db.run(sql`ALTER TABLE \`_application_documents_v\` ADD \`version_verified_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`_application_documents_v\` ADD \`version_verified_at\` text;`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_version_verification_st_idx\` ON \`_application_documents_v\` (\`version_verification_status\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_version_verified_by_idx\` ON \`_application_documents_v\` (\`version_verified_by_id\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`kyc_reviews_id\` integer REFERENCES kyc_reviews(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_kyc_reviews_id_idx\` ON \`payload_locked_documents_rels\` (\`kyc_reviews_id\`);`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_application_documents\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`application_id\` integer NOT NULL,
  	\`kind\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`url\` text,
  	\`thumbnail_u_r_l\` text,
  	\`filename\` text,
  	\`mime_type\` text,
  	\`filesize\` numeric,
  	\`width\` numeric,
  	\`height\` numeric,
  	\`_stored\` integer,
  	\`_transforms\` text,
  	\`original_filename\` text,
  	\`original_url\` text,
  	\`original_mime_type\` text,
  	\`original_filesize\` numeric,
  	\`original_width\` numeric,
  	\`original_height\` numeric,
  	\`original_prefix\` text,
  	\`original__objectkey\` text,
  	\`original__stored\` integer,
  	\`focal_x\` numeric,
  	\`focal_y\` numeric,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`application_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new_application_documents\`("id", "owner_id", "application_id", "kind", "updated_at", "created_at", "url", "thumbnail_u_r_l", "filename", "mime_type", "filesize", "width", "height", "_stored", "_transforms", "original_filename", "original_url", "original_mime_type", "original_filesize", "original_width", "original_height", "original_prefix", "original__objectkey", "original__stored", "focal_x", "focal_y") SELECT "id", "owner_id", "application_id", "kind", "updated_at", "created_at", "url", "thumbnail_u_r_l", "filename", "mime_type", "filesize", "width", "height", "_stored", "_transforms", "original_filename", "original_url", "original_mime_type", "original_filesize", "original_width", "original_height", "original_prefix", "original__objectkey", "original__stored", "focal_x", "focal_y" FROM \`application_documents\`;`)
  await db.run(sql`ALTER TABLE \`__new_application_documents\` RENAME TO \`application_documents\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`application_documents_owner_idx\` ON \`application_documents\` (\`owner_id\`);`)
  await db.run(sql`CREATE INDEX \`application_documents_application_idx\` ON \`application_documents\` (\`application_id\`);`)
  await db.run(sql`CREATE INDEX \`application_documents_updated_at_idx\` ON \`application_documents\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`application_documents_created_at_idx\` ON \`application_documents\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`application_documents_filename_idx\` ON \`application_documents\` (\`filename\`);`)
  await db.run(sql`CREATE INDEX \`application_documents_original_original_filename_idx\` ON \`application_documents\` (\`original_filename\`);`)
  await db.run(sql`CREATE TABLE \`__new__application_documents_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_application_id\` integer NOT NULL,
  	\`version_kind\` text NOT NULL,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`version_url\` text,
  	\`version_thumbnail_u_r_l\` text,
  	\`version_filename\` text,
  	\`version_mime_type\` text,
  	\`version_filesize\` numeric,
  	\`version_width\` numeric,
  	\`version_height\` numeric,
  	\`version__stored\` integer,
  	\`version__transforms\` text,
  	\`version_original_filename\` text,
  	\`version_original_url\` text,
  	\`version_original_mime_type\` text,
  	\`version_original_filesize\` numeric,
  	\`version_original_width\` numeric,
  	\`version_original_height\` numeric,
  	\`version_original_prefix\` text,
  	\`version_original__objectkey\` text,
  	\`version_original__stored\` integer,
  	\`version_focal_x\` numeric,
  	\`version_focal_y\` numeric,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`application_documents\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_application_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new__application_documents_v\`("id", "parent_id", "version_owner_id", "version_application_id", "version_kind", "version_updated_at", "version_created_at", "version_url", "version_thumbnail_u_r_l", "version_filename", "version_mime_type", "version_filesize", "version_width", "version_height", "version__stored", "version__transforms", "version_original_filename", "version_original_url", "version_original_mime_type", "version_original_filesize", "version_original_width", "version_original_height", "version_original_prefix", "version_original__objectkey", "version_original__stored", "version_focal_x", "version_focal_y", "created_at", "updated_at") SELECT "id", "parent_id", "version_owner_id", "version_application_id", "version_kind", "version_updated_at", "version_created_at", "version_url", "version_thumbnail_u_r_l", "version_filename", "version_mime_type", "version_filesize", "version_width", "version_height", "version__stored", "version__transforms", "version_original_filename", "version_original_url", "version_original_mime_type", "version_original_filesize", "version_original_width", "version_original_height", "version_original_prefix", "version_original__objectkey", "version_original__stored", "version_focal_x", "version_focal_y", "created_at", "updated_at" FROM \`_application_documents_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__application_documents_v\` RENAME TO \`_application_documents_v\`;`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_parent_idx\` ON \`_application_documents_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_version_owner_idx\` ON \`_application_documents_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_version_application_idx\` ON \`_application_documents_v\` (\`version_application_id\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_version_updated_at_idx\` ON \`_application_documents_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_version_created_at_idx\` ON \`_application_documents_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_version_filename_idx\` ON \`_application_documents_v\` (\`version_filename\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_version_original_version_origin_idx\` ON \`_application_documents_v\` (\`version_original_filename\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_created_at_idx\` ON \`_application_documents_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_application_documents_v_updated_at_idx\` ON \`_application_documents_v\` (\`updated_at\`);`)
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
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "account_restrictions_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "fx_rates_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id") SELECT "id", "order", "parent_id", "path", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "holds_id", "card_transactions_id", "gateway_messages_id", "adjustments_id", "risk_flags_id", "scheduled_transfers_id", "loan_applications_id", "sanctions_entries_id", "screening_hits_id", "compliance_log_id", "account_restrictions_id", "teller_drawers_id", "teller_transactions_id", "atms_id", "atm_transactions_id", "atm_sessions_id", "atm_cash_events_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "notifications_id", "beneficiaries_id", "gl_accounts_id", "journal_entries_id", "fx_rates_id", "leaders_id", "vacancies_id", "job_applications_id", "job_application_documents_id", "careers_audit_id", "admins_id", "media_id", "folders_id", "tags_id", "otp_challenges_id", "whatsapp_sessions_id", "push_subscriptions_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`DROP INDEX \`users_risk_rating_idx\`;`)
  await db.run(sql`DROP INDEX \`users_kyc_review_due_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`risk_rating\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`kyc_review_due\`;`)
  await db.run(sql`DROP INDEX \`_users_v_version_version_risk_rating_idx\`;`)
  await db.run(sql`DROP INDEX \`_users_v_version_version_kyc_review_due_idx\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_risk_rating\`;`)
  await db.run(sql`ALTER TABLE \`_users_v\` DROP COLUMN \`version_kyc_review_due\`;`)
  // The collections' own tables go last: dropping one while the locked-documents table still references it fails.
  await db.run(sql`DROP TABLE \`kyc_reviews\`;`)
  await db.run(sql`DROP TABLE \`kyc_reviews_rels\`;`)
  await db.run(sql`DROP TABLE \`_kyc_reviews_v\`;`)
  await db.run(sql`DROP TABLE \`_kyc_reviews_v_rels\`;`)
  await db.run(sql`DROP TABLE \`applications_beneficial_owners\`;`)
  await db.run(sql`DROP TABLE \`_applications_v_version_beneficial_owners\`;`)
  await db.run(sql`DROP TABLE \`application_documents\`;`)
  await db.run(sql`DROP TABLE \`_application_documents_v\`;`)
}
