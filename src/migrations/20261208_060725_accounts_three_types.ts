import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`opened_in_app\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`business_name\` text;`)
  await db.run(sql`ALTER TABLE \`accounts\` ADD \`registration_number\` text;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_opened_in_app\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_business_name\` text;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` ADD \`version_registration_number\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`opened_in_app\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`business_name\`;`)
  await db.run(sql`ALTER TABLE \`accounts\` DROP COLUMN \`registration_number\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_opened_in_app\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_business_name\`;`)
  await db.run(sql`ALTER TABLE \`_accounts_v\` DROP COLUMN \`version_registration_number\`;`)
}
