import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'
import { riskProfile } from '../lib/kyc'

/**
 * Onboarding per country and customer risk: applications get jurisdiction (existing: ZM), source of wealth, the risk
 * rating worked out at submission, and enhanced due diligence (status, note, who and when).
 * Applications already submitted and not yet decided are rated now from what they declared, so a high-risk applicant
 * in the queue still needs enhanced due diligence before approval. Decided applications are left as they are.
 * No money moves. Atomic. Rolling back is refused once any South African application or completed enhanced due
 * diligence exists: roll forward with a fix instead.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT kyc_onboarding;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT kyc_onboarding;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT kyc_onboarding;`); await db.run(sql`RELEASE SAVEPOINT kyc_onboarding;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)

type Pending = { id: number; account_type: string | null; nationality: string | null; politically_exposed: number | null; source_of_funds: string | null; employment: string | null; monthly_income: number | null }
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    if (!(await hasColumn(db, 'applications', 'risk_rating'))) await upStatements(db)
    const pending = await db.all<Pending>(sql`SELECT id, account_type, nationality, politically_exposed, source_of_funds, employment, monthly_income FROM \`applications\` WHERE \`status\` IN ('submitted', 'under-review', 'needs-information') AND \`risk_rating\` IS NULL;`)
    for (const a of pending) {
      const r = riskProfile({ jurisdiction: 'ZM', accountType: a.account_type ?? undefined, nationality: a.nationality ?? undefined, politicallyExposed: a.politically_exposed === 1, sourceOfFunds: a.source_of_funds ?? undefined, employment: a.employment ?? undefined, monthlyIncome: Number(a.monthly_income ?? 0) })
      await db.run(sql`UPDATE \`applications\` SET \`risk_score\` = ${r.score}, \`risk_rating\` = ${r.rating}, \`risk_factors\` = ${r.factors.join('\n') || 'None'}, \`edd_status\` = ${r.rating === 'high' ? 'required' : 'not-required'} WHERE \`id\` = ${a.id};`)
    }
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const n = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`applications\` WHERE \`jurisdiction\` = 'ZA' OR \`edd_status\` IN ('approved', 'declined');`))[0]?.n ?? 0
  if (n > 0) throw new Error('Refusing to roll back: South African applications or enhanced due diligence records exist. Roll forward with a fix instead.')
  await downStatements(db)
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`ALTER TABLE \`applications\` ADD \`jurisdiction\` text DEFAULT 'ZM';`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`source_of_wealth\` text;`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`risk_score\` numeric;`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`risk_rating\` text;`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`risk_factors\` text;`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`edd_status\` text DEFAULT 'not-required';`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`edd_note\` text;`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`edd_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`applications\` ADD \`edd_at\` text;`)
  await db.run(sql`CREATE INDEX \`applications_jurisdiction_idx\` ON \`applications\` (\`jurisdiction\`);`)
  await db.run(sql`CREATE INDEX \`applications_risk_rating_idx\` ON \`applications\` (\`risk_rating\`);`)
  await db.run(sql`CREATE INDEX \`applications_edd_status_idx\` ON \`applications\` (\`edd_status\`);`)
  await db.run(sql`CREATE INDEX \`applications_edd_by_idx\` ON \`applications\` (\`edd_by_id\`);`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_jurisdiction\` text DEFAULT 'ZM';`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_source_of_wealth\` text;`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_risk_score\` numeric;`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_risk_rating\` text;`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_risk_factors\` text;`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_edd_status\` text DEFAULT 'not-required';`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_edd_note\` text;`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_edd_by_id\` integer REFERENCES admins(id);`)
  await db.run(sql`ALTER TABLE \`_applications_v\` ADD \`version_edd_at\` text;`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_jurisdiction_idx\` ON \`_applications_v\` (\`version_jurisdiction\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_risk_rating_idx\` ON \`_applications_v\` (\`version_risk_rating\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_edd_status_idx\` ON \`_applications_v\` (\`version_edd_status\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_edd_by_idx\` ON \`_applications_v\` (\`version_edd_by_id\`);`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_applications\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`owner_id\` integer NOT NULL,
  	\`status\` text DEFAULT 'draft',
  	\`demo_account_number\` text,
  	\`channel\` text DEFAULT 'web',
  	\`submitted_at\` text,
  	\`account_type\` text DEFAULT 'Everyday',
  	\`full_name\` text,
  	\`phone\` text,
  	\`birth_date\` text,
  	\`nationality\` text,
  	\`id_number\` text,
  	\`address\` text,
  	\`city\` text,
  	\`province\` text,
  	\`employment\` text,
  	\`source_of_funds\` text,
  	\`id_type\` text DEFAULT 'NRC',
  	\`monthly_income\` numeric,
  	\`politically_exposed\` integer DEFAULT false,
  	\`terms_accepted\` integer DEFAULT false,
  	\`privacy_accepted\` integer DEFAULT false,
  	\`applicant_message\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new_applications\`("id", "owner_id", "status", "demo_account_number", "channel", "submitted_at", "account_type", "full_name", "phone", "birth_date", "nationality", "id_number", "address", "city", "province", "employment", "source_of_funds", "id_type", "monthly_income", "politically_exposed", "terms_accepted", "privacy_accepted", "applicant_message", "updated_at", "created_at") SELECT "id", "owner_id", "status", "demo_account_number", "channel", "submitted_at", "account_type", "full_name", "phone", "birth_date", "nationality", "id_number", "address", "city", "province", "employment", "source_of_funds", "id_type", "monthly_income", "politically_exposed", "terms_accepted", "privacy_accepted", "applicant_message", "updated_at", "created_at" FROM \`applications\`;`)
  await db.run(sql`DROP TABLE \`applications\`;`)
  await db.run(sql`ALTER TABLE \`__new_applications\` RENAME TO \`applications\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE UNIQUE INDEX \`applications_owner_idx\` ON \`applications\` (\`owner_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`applications_demo_account_number_idx\` ON \`applications\` (\`demo_account_number\`);`)
  await db.run(sql`CREATE INDEX \`applications_channel_idx\` ON \`applications\` (\`channel\`);`)
  await db.run(sql`CREATE INDEX \`applications_updated_at_idx\` ON \`applications\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`applications_created_at_idx\` ON \`applications\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`__new__applications_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_owner_id\` integer NOT NULL,
  	\`version_status\` text DEFAULT 'draft',
  	\`version_demo_account_number\` text,
  	\`version_channel\` text DEFAULT 'web',
  	\`version_submitted_at\` text,
  	\`version_account_type\` text DEFAULT 'Everyday',
  	\`version_full_name\` text,
  	\`version_phone\` text,
  	\`version_birth_date\` text,
  	\`version_nationality\` text,
  	\`version_id_number\` text,
  	\`version_address\` text,
  	\`version_city\` text,
  	\`version_province\` text,
  	\`version_employment\` text,
  	\`version_source_of_funds\` text,
  	\`version_id_type\` text DEFAULT 'NRC',
  	\`version_monthly_income\` numeric,
  	\`version_politically_exposed\` integer DEFAULT false,
  	\`version_terms_accepted\` integer DEFAULT false,
  	\`version_privacy_accepted\` integer DEFAULT false,
  	\`version_applicant_message\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_owner_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new__applications_v\`("id", "parent_id", "version_owner_id", "version_status", "version_demo_account_number", "version_channel", "version_submitted_at", "version_account_type", "version_full_name", "version_phone", "version_birth_date", "version_nationality", "version_id_number", "version_address", "version_city", "version_province", "version_employment", "version_source_of_funds", "version_id_type", "version_monthly_income", "version_politically_exposed", "version_terms_accepted", "version_privacy_accepted", "version_applicant_message", "version_updated_at", "version_created_at", "created_at", "updated_at") SELECT "id", "parent_id", "version_owner_id", "version_status", "version_demo_account_number", "version_channel", "version_submitted_at", "version_account_type", "version_full_name", "version_phone", "version_birth_date", "version_nationality", "version_id_number", "version_address", "version_city", "version_province", "version_employment", "version_source_of_funds", "version_id_type", "version_monthly_income", "version_politically_exposed", "version_terms_accepted", "version_privacy_accepted", "version_applicant_message", "version_updated_at", "version_created_at", "created_at", "updated_at" FROM \`_applications_v\`;`)
  await db.run(sql`DROP TABLE \`_applications_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__applications_v\` RENAME TO \`_applications_v\`;`)
  await db.run(sql`CREATE INDEX \`_applications_v_parent_idx\` ON \`_applications_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_owner_idx\` ON \`_applications_v\` (\`version_owner_id\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_demo_account_number_idx\` ON \`_applications_v\` (\`version_demo_account_number\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_channel_idx\` ON \`_applications_v\` (\`version_channel\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_updated_at_idx\` ON \`_applications_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_version_version_created_at_idx\` ON \`_applications_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_created_at_idx\` ON \`_applications_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_applications_v_updated_at_idx\` ON \`_applications_v\` (\`updated_at\`);`)
}
