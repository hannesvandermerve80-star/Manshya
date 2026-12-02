import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`job_applications\` ADD \`published_leader_id\` integer REFERENCES leaders(id);`)
  await db.run(sql`ALTER TABLE \`job_applications\` ADD \`declarations_photo_publication\` integer;`)
  await db.run(sql`CREATE INDEX \`job_applications_published_leader_idx\` ON \`job_applications\` (\`published_leader_id\`);`)
  await db.run(sql`ALTER TABLE \`_job_applications_v\` ADD \`version_published_leader_id\` integer REFERENCES leaders(id);`)
  await db.run(sql`ALTER TABLE \`_job_applications_v\` ADD \`version_declarations_photo_publication\` integer;`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_published_leader_idx\` ON \`_job_applications_v\` (\`version_published_leader_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_job_applications\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text NOT NULL,
  	\`vacancy_id\` integer NOT NULL,
  	\`vacancy_title\` text,
  	\`job_reference\` text,
  	\`status\` text DEFAULT 'Application Received' NOT NULL,
  	\`public_message\` text,
  	\`interview_details\` text,
  	\`first_name\` text NOT NULL,
  	\`middle_name\` text,
  	\`surname\` text NOT NULL,
  	\`full_name\` text,
  	\`email\` text NOT NULL,
  	\`phone\` text,
  	\`alt_phone\` text,
  	\`date_of_birth\` text,
  	\`nationality\` text,
  	\`id_number\` text,
  	\`work_authorisation\` text,
  	\`address\` text,
  	\`city\` text,
  	\`province\` text,
  	\`country\` text,
  	\`highest_qualification\` text,
  	\`total_years_experience\` numeric,
  	\`leadership_experience\` text,
  	\`declarations_accuracy\` integer,
  	\`declarations_verification\` integer,
  	\`declarations_privacy\` integer,
  	\`declarations_false_information\` integer,
  	\`declarations_conflict_of_interest\` integer,
  	\`declarations_conflict_details\` text,
  	\`declarations_regulatory_fit_and_proper\` integer,
  	\`declarations_regulatory_background\` integer,
  	\`signature_name\` text,
  	\`signature_date\` text,
  	\`submitted_at\` text,
  	\`retain_until\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`vacancy_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new_job_applications\`("id", "reference", "vacancy_id", "vacancy_title", "job_reference", "status", "public_message", "interview_details", "first_name", "middle_name", "surname", "full_name", "email", "phone", "alt_phone", "date_of_birth", "nationality", "id_number", "work_authorisation", "address", "city", "province", "country", "highest_qualification", "total_years_experience", "leadership_experience", "declarations_accuracy", "declarations_verification", "declarations_privacy", "declarations_false_information", "declarations_conflict_of_interest", "declarations_conflict_details", "declarations_regulatory_fit_and_proper", "declarations_regulatory_background", "signature_name", "signature_date", "submitted_at", "retain_until", "updated_at", "created_at") SELECT "id", "reference", "vacancy_id", "vacancy_title", "job_reference", "status", "public_message", "interview_details", "first_name", "middle_name", "surname", "full_name", "email", "phone", "alt_phone", "date_of_birth", "nationality", "id_number", "work_authorisation", "address", "city", "province", "country", "highest_qualification", "total_years_experience", "leadership_experience", "declarations_accuracy", "declarations_verification", "declarations_privacy", "declarations_false_information", "declarations_conflict_of_interest", "declarations_conflict_details", "declarations_regulatory_fit_and_proper", "declarations_regulatory_background", "signature_name", "signature_date", "submitted_at", "retain_until", "updated_at", "created_at" FROM \`job_applications\`;`)
  await db.run(sql`DROP TABLE \`job_applications\`;`)
  await db.run(sql`ALTER TABLE \`__new_job_applications\` RENAME TO \`job_applications\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE UNIQUE INDEX \`job_applications_reference_idx\` ON \`job_applications\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_vacancy_idx\` ON \`job_applications\` (\`vacancy_id\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_status_idx\` ON \`job_applications\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_full_name_idx\` ON \`job_applications\` (\`full_name\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_email_idx\` ON \`job_applications\` (\`email\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_updated_at_idx\` ON \`job_applications\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_created_at_idx\` ON \`job_applications\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`__new__job_applications_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_reference\` text NOT NULL,
  	\`version_vacancy_id\` integer NOT NULL,
  	\`version_vacancy_title\` text,
  	\`version_job_reference\` text,
  	\`version_status\` text DEFAULT 'Application Received' NOT NULL,
  	\`version_public_message\` text,
  	\`version_interview_details\` text,
  	\`version_first_name\` text NOT NULL,
  	\`version_middle_name\` text,
  	\`version_surname\` text NOT NULL,
  	\`version_full_name\` text,
  	\`version_email\` text NOT NULL,
  	\`version_phone\` text,
  	\`version_alt_phone\` text,
  	\`version_date_of_birth\` text,
  	\`version_nationality\` text,
  	\`version_id_number\` text,
  	\`version_work_authorisation\` text,
  	\`version_address\` text,
  	\`version_city\` text,
  	\`version_province\` text,
  	\`version_country\` text,
  	\`version_highest_qualification\` text,
  	\`version_total_years_experience\` numeric,
  	\`version_leadership_experience\` text,
  	\`version_declarations_accuracy\` integer,
  	\`version_declarations_verification\` integer,
  	\`version_declarations_privacy\` integer,
  	\`version_declarations_false_information\` integer,
  	\`version_declarations_conflict_of_interest\` integer,
  	\`version_declarations_conflict_details\` text,
  	\`version_declarations_regulatory_fit_and_proper\` integer,
  	\`version_declarations_regulatory_background\` integer,
  	\`version_signature_name\` text,
  	\`version_signature_date\` text,
  	\`version_submitted_at\` text,
  	\`version_retain_until\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_vacancy_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`INSERT INTO \`__new__job_applications_v\`("id", "parent_id", "version_reference", "version_vacancy_id", "version_vacancy_title", "version_job_reference", "version_status", "version_public_message", "version_interview_details", "version_first_name", "version_middle_name", "version_surname", "version_full_name", "version_email", "version_phone", "version_alt_phone", "version_date_of_birth", "version_nationality", "version_id_number", "version_work_authorisation", "version_address", "version_city", "version_province", "version_country", "version_highest_qualification", "version_total_years_experience", "version_leadership_experience", "version_declarations_accuracy", "version_declarations_verification", "version_declarations_privacy", "version_declarations_false_information", "version_declarations_conflict_of_interest", "version_declarations_conflict_details", "version_declarations_regulatory_fit_and_proper", "version_declarations_regulatory_background", "version_signature_name", "version_signature_date", "version_submitted_at", "version_retain_until", "version_updated_at", "version_created_at", "created_at", "updated_at") SELECT "id", "parent_id", "version_reference", "version_vacancy_id", "version_vacancy_title", "version_job_reference", "version_status", "version_public_message", "version_interview_details", "version_first_name", "version_middle_name", "version_surname", "version_full_name", "version_email", "version_phone", "version_alt_phone", "version_date_of_birth", "version_nationality", "version_id_number", "version_work_authorisation", "version_address", "version_city", "version_province", "version_country", "version_highest_qualification", "version_total_years_experience", "version_leadership_experience", "version_declarations_accuracy", "version_declarations_verification", "version_declarations_privacy", "version_declarations_false_information", "version_declarations_conflict_of_interest", "version_declarations_conflict_details", "version_declarations_regulatory_fit_and_proper", "version_declarations_regulatory_background", "version_signature_name", "version_signature_date", "version_submitted_at", "version_retain_until", "version_updated_at", "version_created_at", "created_at", "updated_at" FROM \`_job_applications_v\`;`)
  await db.run(sql`DROP TABLE \`_job_applications_v\`;`)
  await db.run(sql`ALTER TABLE \`__new__job_applications_v\` RENAME TO \`_job_applications_v\`;`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_parent_idx\` ON \`_job_applications_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_reference_idx\` ON \`_job_applications_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_vacancy_idx\` ON \`_job_applications_v\` (\`version_vacancy_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_status_idx\` ON \`_job_applications_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_full_name_idx\` ON \`_job_applications_v\` (\`version_full_name\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_email_idx\` ON \`_job_applications_v\` (\`version_email\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_updated_at_idx\` ON \`_job_applications_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_version_created_at_idx\` ON \`_job_applications_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_created_at_idx\` ON \`_job_applications_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_updated_at_idx\` ON \`_job_applications_v\` (\`updated_at\`);`)
}
