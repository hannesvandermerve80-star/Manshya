import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`vacancies_documents\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`label\` text NOT NULL,
  	\`description\` text,
  	\`requirement\` text DEFAULT 'mandatory' NOT NULL,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`vacancies_documents_order_idx\` ON \`vacancies_documents\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_documents_parent_id_idx\` ON \`vacancies_documents\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`vacancies\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`title\` text NOT NULL,
  	\`slug\` text NOT NULL,
  	\`reference\` text,
  	\`status\` text DEFAULT 'draft' NOT NULL,
  	\`demonstration\` integer DEFAULT false,
  	\`category\` text DEFAULT 'specialist' NOT NULL,
  	\`department\` text NOT NULL,
  	\`employment_type\` text DEFAULT 'Full-time' NOT NULL,
  	\`location\` text DEFAULT 'Zambia' NOT NULL,
  	\`min_experience_years\` numeric DEFAULT 0,
  	\`min_experience\` text DEFAULT 'No work experience required' NOT NULL,
  	\`closing_date\` text,
  	\`regulated\` integer DEFAULT false,
  	\`summary\` text NOT NULL,
  	\`about\` text,
  	\`responsibilities\` text,
  	\`academic\` text,
  	\`professional\` text,
  	\`experience_requirements\` text,
  	\`skills\` text,
  	\`additional\` text,
  	\`application_instructions\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`vacancies_slug_idx\` ON \`vacancies\` (\`slug\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`vacancies_reference_idx\` ON \`vacancies\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_status_idx\` ON \`vacancies\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_category_idx\` ON \`vacancies\` (\`category\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_updated_at_idx\` ON \`vacancies\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_created_at_idx\` ON \`vacancies\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`vacancies_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`vacancies_rels_order_idx\` ON \`vacancies_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_rels_parent_idx\` ON \`vacancies_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_rels_path_idx\` ON \`vacancies_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_rels_admins_id_idx\` ON \`vacancies_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`vacancies_rels_users_id_idx\` ON \`vacancies_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_vacancies_v_version_documents\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`label\` text NOT NULL,
  	\`description\` text,
  	\`requirement\` text DEFAULT 'mandatory' NOT NULL,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_vacancies_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_documents_order_idx\` ON \`_vacancies_v_version_documents\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_documents_parent_id_idx\` ON \`_vacancies_v_version_documents\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_vacancies_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_title\` text NOT NULL,
  	\`version_slug\` text NOT NULL,
  	\`version_reference\` text,
  	\`version_status\` text DEFAULT 'draft' NOT NULL,
  	\`version_demonstration\` integer DEFAULT false,
  	\`version_category\` text DEFAULT 'specialist' NOT NULL,
  	\`version_department\` text NOT NULL,
  	\`version_employment_type\` text DEFAULT 'Full-time' NOT NULL,
  	\`version_location\` text DEFAULT 'Zambia' NOT NULL,
  	\`version_min_experience_years\` numeric DEFAULT 0,
  	\`version_min_experience\` text DEFAULT 'No work experience required' NOT NULL,
  	\`version_closing_date\` text,
  	\`version_regulated\` integer DEFAULT false,
  	\`version_summary\` text NOT NULL,
  	\`version_about\` text,
  	\`version_responsibilities\` text,
  	\`version_academic\` text,
  	\`version_professional\` text,
  	\`version_experience_requirements\` text,
  	\`version_skills\` text,
  	\`version_additional\` text,
  	\`version_application_instructions\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_vacancies_v_parent_idx\` ON \`_vacancies_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_version_slug_idx\` ON \`_vacancies_v\` (\`version_slug\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_version_reference_idx\` ON \`_vacancies_v\` (\`version_reference\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_version_status_idx\` ON \`_vacancies_v\` (\`version_status\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_version_category_idx\` ON \`_vacancies_v\` (\`version_category\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_version_updated_at_idx\` ON \`_vacancies_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_version_version_created_at_idx\` ON \`_vacancies_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_created_at_idx\` ON \`_vacancies_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_updated_at_idx\` ON \`_vacancies_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_vacancies_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_vacancies_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_vacancies_v_rels_order_idx\` ON \`_vacancies_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_rels_parent_idx\` ON \`_vacancies_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_rels_path_idx\` ON \`_vacancies_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_rels_admins_id_idx\` ON \`_vacancies_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_vacancies_v_rels_users_id_idx\` ON \`_vacancies_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`job_applications_education\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`kind\` text,
  	\`qualification\` text,
  	\`institution\` text,
  	\`field_of_study\` text,
  	\`year_completed\` text,
  	\`country\` text,
  	\`membership_body\` text,
  	\`membership_number\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`job_applications_education_order_idx\` ON \`job_applications_education\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_education_parent_id_idx\` ON \`job_applications_education\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`job_applications_experience\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`employer\` text,
  	\`position\` text,
  	\`start_date\` text,
  	\`end_date\` text,
  	\`current\` integer,
  	\`responsibilities\` text,
  	\`achievements\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`job_applications_experience_order_idx\` ON \`job_applications_experience\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_experience_parent_id_idx\` ON \`job_applications_experience\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`job_applications_internal_notes\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`note\` text NOT NULL,
  	\`by\` text,
  	\`at\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`job_applications_internal_notes_order_idx\` ON \`job_applications_internal_notes\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_internal_notes_parent_id_idx\` ON \`job_applications_internal_notes\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`job_applications_status_history\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`status\` text,
  	\`at\` text,
  	\`message\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`job_applications_status_history_order_idx\` ON \`job_applications_status_history\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_status_history_parent_id_idx\` ON \`job_applications_status_history\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`job_applications\` (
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
  await db.run(sql`CREATE UNIQUE INDEX \`job_applications_reference_idx\` ON \`job_applications\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_vacancy_idx\` ON \`job_applications\` (\`vacancy_id\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_status_idx\` ON \`job_applications\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_full_name_idx\` ON \`job_applications\` (\`full_name\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_email_idx\` ON \`job_applications\` (\`email\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_updated_at_idx\` ON \`job_applications\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_created_at_idx\` ON \`job_applications\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`job_applications_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`job_applications_rels_order_idx\` ON \`job_applications_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_rels_parent_idx\` ON \`job_applications_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_rels_path_idx\` ON \`job_applications_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_rels_admins_id_idx\` ON \`job_applications_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`job_applications_rels_users_id_idx\` ON \`job_applications_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_job_applications_v_version_education\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`kind\` text,
  	\`qualification\` text,
  	\`institution\` text,
  	\`field_of_study\` text,
  	\`year_completed\` text,
  	\`country\` text,
  	\`membership_body\` text,
  	\`membership_number\` text,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_job_applications_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_education_order_idx\` ON \`_job_applications_v_version_education\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_education_parent_id_idx\` ON \`_job_applications_v_version_education\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_job_applications_v_version_experience\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`employer\` text,
  	\`position\` text,
  	\`start_date\` text,
  	\`end_date\` text,
  	\`current\` integer,
  	\`responsibilities\` text,
  	\`achievements\` text,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_job_applications_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_experience_order_idx\` ON \`_job_applications_v_version_experience\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_experience_parent_id_idx\` ON \`_job_applications_v_version_experience\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_job_applications_v_version_internal_notes\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`note\` text NOT NULL,
  	\`by\` text,
  	\`at\` text,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_job_applications_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_internal_notes_order_idx\` ON \`_job_applications_v_version_internal_notes\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_internal_notes_parent_id_idx\` ON \`_job_applications_v_version_internal_notes\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_job_applications_v_version_status_history\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`status\` text,
  	\`at\` text,
  	\`message\` text,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_job_applications_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_status_history_order_idx\` ON \`_job_applications_v_version_status_history\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_version_status_history_parent_id_idx\` ON \`_job_applications_v_version_status_history\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_job_applications_v\` (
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
  await db.run(sql`CREATE TABLE \`_job_applications_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_job_applications_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_job_applications_v_rels_order_idx\` ON \`_job_applications_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_rels_parent_idx\` ON \`_job_applications_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_rels_path_idx\` ON \`_job_applications_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_rels_admins_id_idx\` ON \`_job_applications_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_applications_v_rels_users_id_idx\` ON \`_job_applications_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`job_application_documents\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`application_id\` integer,
  	\`vacancy_id\` integer NOT NULL,
  	\`draft_token\` text,
  	\`doc_key\` text NOT NULL,
  	\`label\` text NOT NULL,
  	\`original_name\` text,
  	\`verification\` text DEFAULT 'Not Reviewed',
  	\`review_comment\` text,
  	\`request_note\` text,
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
  	FOREIGN KEY (\`application_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`vacancy_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`job_application_documents_application_idx\` ON \`job_application_documents\` (\`application_id\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_vacancy_idx\` ON \`job_application_documents\` (\`vacancy_id\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_draft_token_idx\` ON \`job_application_documents\` (\`draft_token\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_doc_key_idx\` ON \`job_application_documents\` (\`doc_key\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_updated_at_idx\` ON \`job_application_documents\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_created_at_idx\` ON \`job_application_documents\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`job_application_documents_filename_idx\` ON \`job_application_documents\` (\`filename\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_original_original_filename_idx\` ON \`job_application_documents\` (\`original_filename\`);`)
  await db.run(sql`CREATE TABLE \`job_application_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`job_application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`job_application_documents_rels_order_idx\` ON \`job_application_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_rels_parent_idx\` ON \`job_application_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_rels_path_idx\` ON \`job_application_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_rels_admins_id_idx\` ON \`job_application_documents_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`job_application_documents_rels_users_id_idx\` ON \`job_application_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_job_application_documents_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_application_id\` integer,
  	\`version_vacancy_id\` integer NOT NULL,
  	\`version_draft_token\` text,
  	\`version_doc_key\` text NOT NULL,
  	\`version_label\` text NOT NULL,
  	\`version_original_name\` text,
  	\`version_verification\` text DEFAULT 'Not Reviewed',
  	\`version_review_comment\` text,
  	\`version_request_note\` text,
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
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`job_application_documents\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_application_id\`) REFERENCES \`job_applications\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_vacancy_id\`) REFERENCES \`vacancies\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_parent_idx\` ON \`_job_application_documents_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_version_application_idx\` ON \`_job_application_documents_v\` (\`version_application_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_version_vacancy_idx\` ON \`_job_application_documents_v\` (\`version_vacancy_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_version_draft_token_idx\` ON \`_job_application_documents_v\` (\`version_draft_token\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_version_doc_key_idx\` ON \`_job_application_documents_v\` (\`version_doc_key\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_version_updated_at_idx\` ON \`_job_application_documents_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_version_created_at_idx\` ON \`_job_application_documents_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_version_filename_idx\` ON \`_job_application_documents_v\` (\`version_filename\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_version_original_version_or_idx\` ON \`_job_application_documents_v\` (\`version_original_filename\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_created_at_idx\` ON \`_job_application_documents_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_updated_at_idx\` ON \`_job_application_documents_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_job_application_documents_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_job_application_documents_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_rels_order_idx\` ON \`_job_application_documents_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_rels_parent_idx\` ON \`_job_application_documents_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_rels_path_idx\` ON \`_job_application_documents_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_rels_admins_id_idx\` ON \`_job_application_documents_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_job_application_documents_v_rels_users_id_idx\` ON \`_job_application_documents_v_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`careers_audit\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`action\` text NOT NULL,
  	\`actor\` text NOT NULL,
  	\`target\` text NOT NULL,
  	\`detail\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`careers_audit_action_idx\` ON \`careers_audit\` (\`action\`);`)
  await db.run(sql`CREATE INDEX \`careers_audit_target_idx\` ON \`careers_audit\` (\`target\`);`)
  await db.run(sql`CREATE INDEX \`careers_audit_updated_at_idx\` ON \`careers_audit\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`careers_audit_created_at_idx\` ON \`careers_audit\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`careers_audit_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`careers_audit\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`careers_audit_rels_order_idx\` ON \`careers_audit_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`careers_audit_rels_parent_idx\` ON \`careers_audit_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`careers_audit_rels_path_idx\` ON \`careers_audit_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`careers_audit_rels_admins_id_idx\` ON \`careers_audit_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`careers_audit_rels_users_id_idx\` ON \`careers_audit_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE TABLE \`_careers_audit_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_action\` text NOT NULL,
  	\`version_actor\` text NOT NULL,
  	\`version_target\` text NOT NULL,
  	\`version_detail\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`careers_audit\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_parent_idx\` ON \`_careers_audit_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_version_version_action_idx\` ON \`_careers_audit_v\` (\`version_action\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_version_version_target_idx\` ON \`_careers_audit_v\` (\`version_target\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_version_version_updated_at_idx\` ON \`_careers_audit_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_version_version_created_at_idx\` ON \`_careers_audit_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_created_at_idx\` ON \`_careers_audit_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_updated_at_idx\` ON \`_careers_audit_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_careers_audit_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`users_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_careers_audit_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_rels_order_idx\` ON \`_careers_audit_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_rels_parent_idx\` ON \`_careers_audit_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_rels_path_idx\` ON \`_careers_audit_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_rels_admins_id_idx\` ON \`_careers_audit_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`_careers_audit_v_rels_users_id_idx\` ON \`_careers_audit_v_rels\` (\`users_id\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`vacancies_id\` integer REFERENCES vacancies(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`job_applications_id\` integer REFERENCES job_applications(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`job_application_documents_id\` integer REFERENCES job_application_documents(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`careers_audit_id\` integer REFERENCES careers_audit(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_vacancies_id_idx\` ON \`payload_locked_documents_rels\` (\`vacancies_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`job_applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_job_application_documents__idx\` ON \`payload_locked_documents_rels\` (\`job_application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_careers_audit_id_idx\` ON \`payload_locked_documents_rels\` (\`careers_audit_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`vacancies_documents\`;`)
  await db.run(sql`DROP TABLE \`vacancies\`;`)
  await db.run(sql`DROP TABLE \`vacancies_rels\`;`)
  await db.run(sql`DROP TABLE \`_vacancies_v_version_documents\`;`)
  await db.run(sql`DROP TABLE \`_vacancies_v\`;`)
  await db.run(sql`DROP TABLE \`_vacancies_v_rels\`;`)
  await db.run(sql`DROP TABLE \`job_applications_education\`;`)
  await db.run(sql`DROP TABLE \`job_applications_experience\`;`)
  await db.run(sql`DROP TABLE \`job_applications_internal_notes\`;`)
  await db.run(sql`DROP TABLE \`job_applications_status_history\`;`)
  await db.run(sql`DROP TABLE \`job_applications\`;`)
  await db.run(sql`DROP TABLE \`job_applications_rels\`;`)
  await db.run(sql`DROP TABLE \`_job_applications_v_version_education\`;`)
  await db.run(sql`DROP TABLE \`_job_applications_v_version_experience\`;`)
  await db.run(sql`DROP TABLE \`_job_applications_v_version_internal_notes\`;`)
  await db.run(sql`DROP TABLE \`_job_applications_v_version_status_history\`;`)
  await db.run(sql`DROP TABLE \`_job_applications_v\`;`)
  await db.run(sql`DROP TABLE \`_job_applications_v_rels\`;`)
  await db.run(sql`DROP TABLE \`job_application_documents\`;`)
  await db.run(sql`DROP TABLE \`job_application_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`_job_application_documents_v\`;`)
  await db.run(sql`DROP TABLE \`_job_application_documents_v_rels\`;`)
  await db.run(sql`DROP TABLE \`careers_audit\`;`)
  await db.run(sql`DROP TABLE \`careers_audit_rels\`;`)
  await db.run(sql`DROP TABLE \`_careers_audit_v\`;`)
  await db.run(sql`DROP TABLE \`_careers_audit_v_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`media_id\` integer,
  	\`folders_id\` integer,
  	\`tags_id\` integer,
  	\`users_id\` integer,
  	\`applications_id\` integer,
  	\`application_documents_id\` integer,
  	\`support_requests_id\` integer,
  	\`otp_challenges_id\` integer,
  	\`accounts_id\` integer,
  	\`transactions_id\` integer,
  	\`deposits_id\` integer,
  	\`commitment_fees_id\` integer,
  	\`withdrawal_requests_id\` integer,
  	\`notifications_id\` integer,
  	\`beneficiaries_id\` integer,
  	\`bill_payments_id\` integer,
  	\`cards_id\` integer,
  	\`cash_out_codes_id\` integer,
  	\`leaders_id\` integer,
  	\`adjustments_id\` integer,
  	\`risk_flags_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`folders_id\`) REFERENCES \`folders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tags_id\`) REFERENCES \`tags\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`applications_id\`) REFERENCES \`applications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`application_documents_id\`) REFERENCES \`application_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`support_requests_id\`) REFERENCES \`support_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`otp_challenges_id\`) REFERENCES \`otp_challenges\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`accounts_id\`) REFERENCES \`accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`transactions_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`deposits_id\`) REFERENCES \`deposits\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`commitment_fees_id\`) REFERENCES \`commitment_fees\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`withdrawal_requests_id\`) REFERENCES \`withdrawal_requests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`notifications_id\`) REFERENCES \`notifications\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`beneficiaries_id\`) REFERENCES \`beneficiaries\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`bill_payments_id\`) REFERENCES \`bill_payments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`cards_id\`) REFERENCES \`cards\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`cash_out_codes_id\`) REFERENCES \`cash_out_codes\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`leaders_id\`) REFERENCES \`leaders\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`adjustments_id\`) REFERENCES \`adjustments\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`risk_flags_id\`) REFERENCES \`risk_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "adjustments_id", "risk_flags_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "folders_id", "tags_id", "users_id", "applications_id", "application_documents_id", "support_requests_id", "otp_challenges_id", "accounts_id", "transactions_id", "deposits_id", "commitment_fees_id", "withdrawal_requests_id", "notifications_id", "beneficiaries_id", "bill_payments_id", "cards_id", "cash_out_codes_id", "leaders_id", "adjustments_id", "risk_flags_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_admins_id_idx\` ON \`payload_locked_documents_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_media_id_idx\` ON \`payload_locked_documents_rels\` (\`media_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_folders_id_idx\` ON \`payload_locked_documents_rels\` (\`folders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_tags_id_idx\` ON \`payload_locked_documents_rels\` (\`tags_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_applications_id_idx\` ON \`payload_locked_documents_rels\` (\`applications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_application_documents_id_idx\` ON \`payload_locked_documents_rels\` (\`application_documents_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_support_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`support_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_otp_challenges_id_idx\` ON \`payload_locked_documents_rels\` (\`otp_challenges_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_deposits_id_idx\` ON \`payload_locked_documents_rels\` (\`deposits_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_commitment_fees_id_idx\` ON \`payload_locked_documents_rels\` (\`commitment_fees_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_withdrawal_requests_id_idx\` ON \`payload_locked_documents_rels\` (\`withdrawal_requests_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_notifications_id_idx\` ON \`payload_locked_documents_rels\` (\`notifications_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_beneficiaries_id_idx\` ON \`payload_locked_documents_rels\` (\`beneficiaries_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_bill_payments_id_idx\` ON \`payload_locked_documents_rels\` (\`bill_payments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cards_id_idx\` ON \`payload_locked_documents_rels\` (\`cards_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_cash_out_codes_id_idx\` ON \`payload_locked_documents_rels\` (\`cash_out_codes_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_leaders_id_idx\` ON \`payload_locked_documents_rels\` (\`leaders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_adjustments_id_idx\` ON \`payload_locked_documents_rels\` (\`adjustments_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_risk_flags_id_idx\` ON \`payload_locked_documents_rels\` (\`risk_flags_id\`);`)
}
