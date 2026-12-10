import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`cards\` ADD \`contactless_enabled\` integer DEFAULT true;`)
  await db.run(sql`ALTER TABLE \`cards\` ADD \`daily_limit\` numeric;`)
  await db.run(sql`ALTER TABLE \`_cards_v\` ADD \`version_contactless_enabled\` integer DEFAULT true;`)
  await db.run(sql`ALTER TABLE \`_cards_v\` ADD \`version_daily_limit\` numeric;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`cards\` DROP COLUMN \`contactless_enabled\`;`)
  await db.run(sql`ALTER TABLE \`cards\` DROP COLUMN \`daily_limit\`;`)
  await db.run(sql`ALTER TABLE \`_cards_v\` DROP COLUMN \`version_contactless_enabled\`;`)
  await db.run(sql`ALTER TABLE \`_cards_v\` DROP COLUMN \`version_daily_limit\`;`)
}
