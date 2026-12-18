import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * K10 and K200 notes in ATM cassettes and cash events (Zambia's Heritage series: K10, K20, K50, K100, K200).
 * Additive: new note columns start at 0, so every cassette keeps its value and cash in ATMs (1020) still equals the
 * notes. Atomic and safe to retry. Rolling back is refused once any K10 or K200 note is recorded in a cassette or a cash
 * event: dropping the columns would lose cash that is on the general ledger.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT atm_notes;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT atm_notes;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT atm_notes;`); await db.run(sql`RELEASE SAVEPOINT atm_notes;`) }
    throw error
  }
}
const hasColumn = async (db: Db, table: string, column: string) => (await db.all<{ name: string }>(sql.raw(`PRAGMA table_info(\`${table}\`);`))).some(c => c.name === column)

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => { if (!(await hasColumn(db, 'atms', 'cash_notes10'))) await upStatements(db) })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const n = (await db.all<{ n: number }>(sql`SELECT (SELECT COUNT(*) FROM \`atms\` WHERE COALESCE(\`cash_notes10\`, 0) <> 0 OR COALESCE(\`cash_notes200\`, 0) <> 0) + (SELECT COUNT(*) FROM \`atm_cash_events\` WHERE COALESCE(\`notes_notes10\`, 0) <> 0 OR COALESCE(\`notes_notes200\`, 0) <> 0) AS n;`))[0]?.n ?? 0
  if (n > 0) throw new Error('Refusing to roll back: K10 or K200 notes are recorded in ATM cash. Roll forward with a fix instead.')
  await atomically(db, () => downStatements(db))
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_notes10\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_notes200\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_notes10\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_notes200\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`notes_notes10\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`notes_notes200\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`before_notes10\` numeric;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`before_notes200\` numeric;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`after_notes10\` numeric;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`after_notes200\` numeric;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_notes_notes10\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_notes_notes200\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_before_notes10\` numeric;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_before_notes200\` numeric;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_after_notes10\` numeric;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_after_notes200\` numeric;`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_notes10\`;`)
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_notes200\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_notes10\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_notes200\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`notes_notes10\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`notes_notes200\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`before_notes10\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`before_notes200\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`after_notes10\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`after_notes200\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_notes_notes10\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_notes_notes200\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_before_notes10\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_before_notes200\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_after_notes10\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_after_notes200\`;`)
}
