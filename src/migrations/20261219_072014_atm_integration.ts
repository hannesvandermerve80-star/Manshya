import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/**
 * ATM integration (step 5): the languages each ATM offers on its screen. Additive (two new tables); no money, notes or
 * existing data involved. Machines without a list offer English. Atomic.
 */
type Db = MigrateUpArgs['db']
async function atomically(db: Db, statements: () => Promise<void>) {
  let own = true
  try { await db.run(sql`BEGIN IMMEDIATE;`) } catch { own = false; await db.run(sql`SAVEPOINT atm_integration;`) }
  try {
    await statements()
    await db.run(own ? sql`COMMIT;` : sql`RELEASE SAVEPOINT atm_integration;`)
  } catch (error) {
    if (own) await db.run(sql`ROLLBACK;`)
    else { await db.run(sql`ROLLBACK TO SAVEPOINT atm_integration;`); await db.run(sql`RELEASE SAVEPOINT atm_integration;`) }
    throw error
  }
}
const tableExists = async (db: Db, name: string) => ((await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${name};`))[0]?.n ?? 0) > 0

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await atomically(db, async () => { if (!(await tableExists(db, 'atms_languages'))) await upStatements(db) })
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await atomically(db, () => downStatements(db))
}

async function upStatements(db: Db): Promise<void> {
  await db.run(sql`CREATE TABLE \`atms_languages\` (
  	\`order\` integer NOT NULL,
  	\`parent_id\` integer NOT NULL,
  	\`value\` text,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`atms\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`atms_languages_order_idx\` ON \`atms_languages\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`atms_languages_parent_idx\` ON \`atms_languages\` (\`parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_atms_v_version_languages\` (
  	\`order\` integer NOT NULL,
  	\`parent_id\` integer NOT NULL,
  	\`value\` text,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_atms_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_atms_v_version_languages_order_idx\` ON \`_atms_v_version_languages\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_atms_v_version_languages_parent_idx\` ON \`_atms_v_version_languages\` (\`parent_id\`);`)
}

async function downStatements(db: Db): Promise<void> {
  await db.run(sql`DROP TABLE \`atms_languages\`;`)
  await db.run(sql`DROP TABLE \`_atms_v_version_languages\`;`)
}
