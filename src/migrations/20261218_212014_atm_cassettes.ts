import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * Multi-currency ATM cassettes (step 2). Each ATM gets cassette rows (position, currency, banknote, capacity, notes,
 * status) in place of its five kwacha note counts: existing notes become cassettes K10 … K200 in kwacha holding exactly
 * the same notes, so cash in ATMs (1020) still equals the cassettes and no journal is needed. ATM cash events gain
 * per-cassette lines and cassette snapshots; pending events are carried over (counts with their snapshot).
 *
 * Atomic. Rolling back is refused once any cassette holds a currency other than kwacha (the old layout cannot hold it).
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT atm_cassettes;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT atm_cassettes;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT atm_cassettes;`); await db.run(sql`RELEASE SAVEPOINT atm_cassettes;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => ((await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n ?? 0) > 0

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => { if (!(await tableExists(db, 'atms_cassettes'))) await upStatements(db) })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const foreign = (await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM \`atms_cassettes\` WHERE \`currency\` <> 'ZMW' AND \`notes\` > 0;`))[0]?.n ?? 0
  if (foreign > 0) throw new Error('Refusing to roll back: ATM cassettes hold currencies other than kwacha. Unload them first, or roll forward with a fix.')
  await atomically(db, () => downStatements(db))
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`CREATE TABLE \`atms_cassettes\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`position\` text NOT NULL,
  	\`currency\` text DEFAULT 'ZMW' NOT NULL,
  	\`denomination\` numeric NOT NULL,
  	\`capacity\` numeric DEFAULT 2500 NOT NULL,
  	\`notes\` numeric DEFAULT 0,
  	\`status\` text DEFAULT 'in-service',
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atms_cassettes_order_idx\` ON \`atms_cassettes\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`atms_cassettes_parent_id_idx\` ON \`atms_cassettes\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_atms_v_version_cassettes\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`position\` text NOT NULL,
  	\`currency\` text DEFAULT 'ZMW' NOT NULL,
  	\`denomination\` numeric NOT NULL,
  	\`capacity\` numeric DEFAULT 2500 NOT NULL,
  	\`notes\` numeric DEFAULT 0,
  	\`status\` text DEFAULT 'in-service',
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_atms_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atms_v_version_cassettes_order_idx\` ON \`_atms_v_version_cassettes\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_cassettes_parent_id_idx\` ON \`_atms_v_version_cassettes\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`atm_cash_events_lines\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`position\` text NOT NULL,
  	\`notes\` numeric NOT NULL,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`atm_cash_events\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atm_cash_events_lines_order_idx\` ON \`atm_cash_events_lines\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`atm_cash_events_lines_parent_id_idx\` ON \`atm_cash_events_lines\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_atm_cash_events_v_version_lines\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`position\` text NOT NULL,
  	\`notes\` numeric NOT NULL,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_atm_cash_events_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_lines_order_idx\` ON \`_atm_cash_events_v_version_lines\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_atm_cash_events_v_version_lines_parent_id_idx\` ON \`_atm_cash_events_v_version_lines\` (\`_parent_id\`);`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`before_cassettes\` text;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`after_cassettes\` text;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` ADD \`differences\` text;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_before_cassettes\` text;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_after_cassettes\` text;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` ADD \`version_differences\` text;`)
  // Existing kwacha notes become one cassette per banknote (positions K10 … K200), capacity at least the notes held.
  for (const d of [10, 20, 50, 100, 200]) {
    await db.run(sql.raw(`INSERT INTO \`atms_cassettes\` (\`_order\`, \`_parent_id\`, \`id\`, \`position\`, \`currency\`, \`denomination\`, \`capacity\`, \`notes\`, \`status\`)
      SELECT ${[10, 20, 50, 100, 200].indexOf(d) + 1}, \`id\`, lower(hex(randomblob(12))), 'K${d}', 'ZMW', ${d}, MAX(2500, COALESCE(\`cash_notes${d}\`, 0)), COALESCE(\`cash_notes${d}\`, 0), 'in-service' FROM \`atms\`;`))
  }
  // Pending cash events recorded with kwacha note counts get the same counts as cassette lines (counts list all five).
  for (const d of [10, 20, 50, 100, 200]) {
    await db.run(sql.raw(`INSERT INTO \`atm_cash_events_lines\` (\`_order\`, \`_parent_id\`, \`id\`, \`position\`, \`notes\`)
      SELECT ${[10, 20, 50, 100, 200].indexOf(d) + 1}, \`id\`, lower(hex(randomblob(12))), 'K${d}', COALESCE(\`notes_notes${d}\`, 0) FROM \`atm_cash_events\`
      WHERE \`status\` = 'pending' AND (\`kind\` = 'count' OR COALESCE(\`notes_notes${d}\`, 0) > 0);`))
  }
  // A pending count also needs its snapshot of the cassettes as recorded.
  await db.run(sql`UPDATE \`atm_cash_events\` SET \`before_cassettes\` = (
    SELECT json_group_array(json_object('position', c.\`position\`, 'currency', c.\`currency\`, 'denomination', c.\`denomination\`, 'capacity', c.\`capacity\`, 'notes', c.\`notes\`, 'status', c.\`status\`))
    FROM \`atms_cassettes\` c WHERE c.\`_parent_id\` = \`atm_cash_events\`.\`atm_id\`) WHERE \`status\` = 'pending' AND \`kind\` = 'count';`)
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_notes10\`;`)
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_notes20\`;`)
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_notes50\`;`)
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_notes100\`;`)
  await db.run(sql`ALTER TABLE \`atms\` DROP COLUMN \`cash_notes200\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_notes10\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_notes20\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_notes50\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_notes100\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` DROP COLUMN \`version_cash_notes200\`;`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`DROP TABLE \`_atms_v_version_cassettes\`;`)
  await db.run(sql`DROP TABLE \`atm_cash_events_lines\`;`)
  await db.run(sql`DROP TABLE \`_atm_cash_events_v_version_lines\`;`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_notes10\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_notes20\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_notes50\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_notes100\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atms\` ADD \`cash_notes200\` numeric DEFAULT 0;`)
  for (const d of [10, 20, 50, 100, 200]) {
    await db.run(sql.raw(`UPDATE \`atms\` SET \`cash_notes${d}\` = COALESCE((SELECT SUM(c.\`notes\`) FROM \`atms_cassettes\` c WHERE c.\`_parent_id\` = \`atms\`.\`id\` AND c.\`currency\` = 'ZMW' AND c.\`denomination\` = ${d}), 0);`))
  }
  await db.run(sql`DROP TABLE \`atms_cassettes\`;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_notes10\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_notes20\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_notes50\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_notes100\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`_atms_v\` ADD \`version_cash_notes200\` numeric DEFAULT 0;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`before_cassettes\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`after_cassettes\`;`)
  await db.run(sql`ALTER TABLE \`atm_cash_events\` DROP COLUMN \`differences\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_before_cassettes\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_after_cassettes\`;`)
  await db.run(sql`ALTER TABLE \`_atm_cash_events_v\` DROP COLUMN \`version_differences\`;`)
}
