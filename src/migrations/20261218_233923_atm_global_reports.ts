import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Global ATM reports (step 4): optional latitude and longitude on each ATM for the network map. Additive, nullable; no
 * money or notes involved. (The new staff security event "report-exported" is a select value stored as text: no column
 * change.) Atomic; rolling back only removes the coordinates.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT atm_global_reports;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT atm_global_reports;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT atm_global_reports;`); await db.run(sql`RELEASE SAVEPOINT atm_global_reports;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => {
    if (await hasColumn(db, 'atms', 'location_latitude')) return
    await db.run(sql`ALTER TABLE \`atms\` ADD \`location_latitude\` numeric;`)
    await db.run(sql`ALTER TABLE \`atms\` ADD \`location_longitude\` numeric;`)
    await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_location_latitude\` numeric;`)
    await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_location_longitude\` numeric;`)
  })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, async () => {
    await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`location_latitude\`;`)
    await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`location_longitude\`;`)
    await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_location_latitude\`;`)
    await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_location_longitude\`;`)
  })
}
