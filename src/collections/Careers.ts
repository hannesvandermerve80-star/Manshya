import path from 'node:path'
import { APIError, type CollectionConfig, type Payload, type PayloadRequest } from 'payload'
import { hasRole, hasRoleField } from './banking-access'
import { APPLICATION_STATUSES, CATEGORY_OPTIONS, DOC_VERIFICATION, EMPLOYMENT_TYPES, WORK_AUTHORISATION, defaultDocuments, jobReference, slugify, type CareerCategory } from '../lib/careers'
import { sendEmail } from '../lib/notify'
import { syncLeaderFromApplication } from '../lib/careers-publish'

const hr = hasRole('hr')
const hrField = hasRoleField('hr')
const never = () => false
const actorOf = (req: PayloadRequest) => (req.user?.collection === 'admins' ? String(req.user.email ?? 'staff') : 'system')

/** Append-only record of who changed what. Written by hooks, never editable. */
export async function audit(payload: Payload, req: PayloadRequest | undefined, action: string, target: string, detail = '') {
  try { await payload.create({ collection: 'careers-audit', overrideAccess: true, data: { action, actor: req ? actorOf(req) : 'system', target, detail: detail.slice(0, 500) } }) }
  catch (error) { payload.logger.error(`[careers-audit] ${error instanceof Error ? error.message : 'failed'}`) }
}

export const CareersAudit: CollectionConfig = {
  slug: 'careers-audit',
  labels: { singular: 'Recruitment audit entry', plural: 'Recruitment audit log' },
  admin: { group: 'Careers', useAsTitle: 'action', defaultColumns: ['action', 'actor', 'target', 'createdAt'] },
  access: { read: hr, create: never, update: never, delete: never },
  timestamps: true,
  fields: [
    { name: 'action', type: 'text', required: true, index: true },
    { name: 'actor', type: 'text', required: true },
    { name: 'target', type: 'text', required: true, index: true },
    { name: 'detail', type: 'text' },
  ],
}

export const Vacancies: CollectionConfig = {
  slug: 'vacancies',
  labels: { singular: 'Vacancy', plural: 'Vacancies' },
  admin: { group: 'Careers', useAsTitle: 'title', defaultColumns: ['title', 'reference', 'category', 'status', 'closingDate'], listSearchableFields: ['title', 'reference', 'department'] },
  access: { read: hr, create: hr, update: hr, delete: hr },
  hooks: {
    beforeValidate: [async ({ data, operation, req }) => {
      if (!data) return data
      if (operation === 'create') {
        data.slug = slugify(String(data.slug || data.title || ''))
        if (!data.reference) {
          const category = (data.category || 'specialist') as CareerCategory
          const last = await req.payload.find({ collection: 'vacancies', overrideAccess: true, depth: 0, limit: 1, sort: '-reference', where: { reference: { like: jobReference(category, 0).slice(0, -3) } } })
          const n = Number(String(last.docs[0]?.reference ?? '').slice(-3)) || 0
          data.reference = jobReference(category, n + 1)
        }
        if (!Array.isArray(data.documents) || !data.documents.length) data.documents = defaultDocuments((data.category || 'specialist') as CareerCategory, data.slug)
      }
      return data
    }],
    beforeChange: [({ data }) => {
      if (data.status === 'open') {
        if (!data.closingDate) throw new APIError('Set a closing date before activating this vacancy.', 400)
        if (new Date(data.closingDate).getTime() < Date.now() - 86_400_000) throw new APIError('The closing date has already passed.', 400)
        if (data.demonstration && process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_VACANCIES !== 'true') throw new APIError('Demonstration vacancies are for testing and cannot be published as real recruitment opportunities. Untick "Demonstration vacancy" only for a genuine vacancy.', 400)
        const docs = Array.isArray(data.documents) ? data.documents : []
        if (!docs.some((x: { requirement?: string }) => x.requirement === 'mandatory')) throw new APIError('Add at least one mandatory document before activating.', 400)
      }
      return data
    }],
    afterChange: [async ({ doc, previousDoc, operation, req }) => {
      if (operation === 'create') await audit(req.payload, req, 'vacancy.created', doc.reference, doc.title)
      else if (previousDoc?.status !== doc.status) await audit(req.payload, req, `vacancy.${doc.status}`, doc.reference, doc.title)
    }],
  },
  fields: [
    { name: 'title', type: 'text', required: true, maxLength: 140 },
    { name: 'slug', type: 'text', required: true, unique: true, index: true, admin: { position: 'sidebar', description: 'The web address: /careers/jobs/<slug>. Set when created.' } },
    { name: 'reference', type: 'text', unique: true, index: true, admin: { position: 'sidebar', description: 'Job reference. Assigned automatically, for example MB-EXE-003.' } },
    { name: 'status', type: 'select', required: true, defaultValue: 'draft', index: true, admin: { position: 'sidebar', description: 'Draft vacancies are hidden. Only an HR administrator can set a vacancy to Open. A vacancy past its closing date shows as closed.' }, options: [{ label: 'Draft (hidden)', value: 'draft' }, { label: 'Open (accepting applications)', value: 'open' }, { label: 'Closed', value: 'closed' }] },
    { name: 'demonstration', type: 'checkbox', defaultValue: false, admin: { position: 'sidebar', description: 'Demonstration vacancy for testing only. Cannot be opened on the live site.' } },
    { name: 'category', type: 'select', required: true, defaultValue: 'specialist', options: CATEGORY_OPTIONS, index: true },
    { name: 'department', type: 'text', required: true, maxLength: 100 },
    { name: 'employmentType', type: 'select', required: true, defaultValue: 'Full-time', options: EMPLOYMENT_TYPES.map(value => ({ label: value, value })) },
    { name: 'location', type: 'text', required: true, defaultValue: 'Zambia', maxLength: 140 },
    { name: 'minExperienceYears', type: 'number', min: 0, max: 50, defaultValue: 0, admin: { description: 'Used by the experience filter.' } },
    { name: 'minExperience', type: 'text', required: true, defaultValue: 'No work experience required', maxLength: 120, admin: { description: 'Shown to applicants, for example "10 years".' } },
    { name: 'closingDate', type: 'date', admin: { date: { pickerAppearance: 'dayOnly' }, description: 'Required to open a vacancy.' } },
    { name: 'regulated', type: 'checkbox', defaultValue: false, admin: { description: 'Regulated position: the applicant must also complete regulatory declarations, and a separate verification step applies. An application is never a Bank of Zambia submission.' } },
    { name: 'summary', type: 'textarea', required: true, maxLength: 400 },
    { name: 'about', type: 'textarea', maxLength: 2000, admin: { description: 'About the bank and the position.' } },
    { name: 'responsibilities', type: 'textarea', maxLength: 4000, admin: { description: 'One responsibility per line.' } },
    { name: 'academic', type: 'textarea', maxLength: 2000, admin: { description: 'Minimum academic qualifications. One per line.' } },
    { name: 'professional', type: 'textarea', maxLength: 2000, admin: { description: 'Professional qualifications. One per line.' } },
    { name: 'experienceRequirements', type: 'textarea', maxLength: 2000, admin: { description: 'Experience requirements. One per line.' } },
    { name: 'skills', type: 'textarea', maxLength: 2000, admin: { description: 'Skills and competencies. One per line.' } },
    { name: 'additional', type: 'textarea', maxLength: 2000, admin: { description: 'Additional requirements, including fit-and-proper where it applies. One per line.' } },
    { name: 'applicationInstructions', type: 'textarea', maxLength: 2000, admin: { description: 'Leave empty to use the standard instructions.' } },
    {
      name: 'documents', type: 'array', labels: { singular: 'Required document', plural: 'Required documents' }, admin: { description: 'Documents the applicant is asked to upload. Filled in from the category when the vacancy is created. Edit freely.' },
      fields: [
        { name: 'key', type: 'text', required: true, maxLength: 60, admin: { description: 'Short code, lower case with dashes, for example "cv".' } },
        { name: 'label', type: 'text', required: true, maxLength: 140 },
        { name: 'description', type: 'text', maxLength: 300 },
        { name: 'requirement', type: 'select', required: true, defaultValue: 'mandatory', options: [{ label: 'Mandatory', value: 'mandatory' }, { label: 'Conditional (where it applies)', value: 'conditional' }, { label: 'Optional', value: 'optional' }] },
      ],
    },
  ],
}

export const JobApplications: CollectionConfig = {
  slug: 'job-applications',
  labels: { singular: 'Job application', plural: 'Job applications' },
  admin: { group: 'Careers', useAsTitle: 'reference', defaultColumns: ['reference', 'fullName', 'vacancyTitle', 'status', 'submittedAt'], listSearchableFields: ['reference', 'fullName', 'email', 'vacancyTitle'] },
  // Applicants never use this API directly: the public routes write with strict validation. Only HR staff can read or change applications.
  access: { read: hr, create: never, update: hr, delete: hasRole() },
  hooks: {
    beforeChange: [async ({ data, originalDoc, operation, req }) => {
      if (operation !== 'update' || !originalDoc) return data
      const now = new Date().toISOString()
      if (data.status && data.status !== originalDoc.status) {
        if (!(APPLICATION_STATUSES as readonly string[]).includes(data.status)) throw new APIError('Unknown status.', 400)
        // Never auto-approve: only a named HR administrator can set the final outcomes.
        data.statusHistory = [...(originalDoc.statusHistory ?? []), { status: data.status, at: now, message: data.publicMessage ?? '' }]
      }
      const before = (originalDoc.internalNotes ?? []).length
      const notes = Array.isArray(data.internalNotes) ? data.internalNotes : originalDoc.internalNotes ?? []
      if (notes.length > before) data.internalNotes = notes.map((n: { note: string; by?: string; at?: string }, i: number) => i < before ? n : { ...n, by: actorOf(req), at: now })
      return data
    }],
    afterChange: [async ({ doc, previousDoc, operation, req }) => {
      if (operation !== 'update' || previousDoc?.status === doc.status) return
      try { const shown = await syncLeaderFromApplication(req.payload, doc, previousDoc?.status); if (shown) await audit(req.payload, req, 'leadership.sync', doc.reference, shown) }
      catch (error) { await audit(req.payload, req, 'leadership.sync-failed', doc.reference, error instanceof Error ? error.message : 'error') }
      let emailed = 'not sent'
      try {
        if (doc.email) {
          const base = (process.env.NEXT_PUBLIC_SITE_URL || process.env.FIGMA_PUBLIC_URL || '').replace(/\/$/, '')
          await sendEmail({ to: doc.email, subject: `Your application ${doc.reference}: ${doc.status}`, text: [
            `Dear ${doc.firstName || 'applicant'},`, '',
            `The status of your application for ${doc.vacancyTitle} (reference ${doc.reference}) is now: ${doc.status}.`,
            doc.publicMessage ? `\n${doc.publicMessage}` : '', '',
            `You can follow your application at ${base}/careers/track-application using your reference and this email address.`, '',
            'Manshya Bank Human Resources', 'VINK Group Pty Ltd',
          ].join('\n') })
          emailed = 'sent'
        }
      } catch { emailed = 'not sent' }
      await audit(req.payload, req, 'application.status', doc.reference, `${previousDoc?.status} → ${doc.status}; applicant email ${emailed}`)
    }],
  },
  fields: [
    { name: 'reference', type: 'text', required: true, unique: true, index: true, access: { update: never }, admin: { readOnly: true } },
    { name: 'vacancy', type: 'relationship', relationTo: 'vacancies', required: true, index: true, access: { update: never } },
    { name: 'vacancyTitle', type: 'text', access: { update: never } },
    { name: 'jobReference', type: 'text', access: { update: never } },
    { name: 'status', type: 'select', required: true, defaultValue: 'Application Received', index: true, options: APPLICATION_STATUSES.map(value => ({ label: value, value })), admin: { position: 'sidebar', description: 'Changing the status emails the applicant (once email is configured) and records it in the history.' } },
    { name: 'publicMessage', type: 'textarea', maxLength: 1000, admin: { position: 'sidebar', description: 'Shown to the applicant on the tracking page and in the status email. Do not put internal comments here.' } },
    { name: 'publishedLeader', type: 'relationship', relationTo: 'leaders', access: { update: never }, admin: { position: 'sidebar', readOnly: true, description: 'Set when this appointment was shown on the Leadership page.' } },
    { name: 'interviewDetails', type: 'textarea', maxLength: 600, admin: { position: 'sidebar', description: 'Date, time, place or link. Shown to the applicant when the status is Interview Scheduled.' } },
    {
      type: 'tabs', tabs: [
        { label: 'Applicant', fields: [
          { name: 'firstName', type: 'text', required: true, access: { update: never } }, { name: 'middleName', type: 'text', access: { update: never } }, { name: 'surname', type: 'text', required: true, access: { update: never } },
          { name: 'fullName', type: 'text', index: true, access: { update: never } },
          { name: 'email', type: 'email', required: true, index: true, access: { update: never } },
          { name: 'phone', type: 'text', access: { update: never } }, { name: 'altPhone', type: 'text', access: { update: never } },
          { name: 'dateOfBirth', type: 'text', access: { update: never } },
          { name: 'nationality', type: 'text', access: { update: never } },
          { name: 'idNumber', type: 'text', access: { update: never }, admin: { description: 'NRC or passport number.' } },
          { name: 'workAuthorisation', type: 'select', options: WORK_AUTHORISATION.map(value => ({ label: value, value })), access: { update: never } },
          { name: 'address', type: 'text', access: { update: never } }, { name: 'city', type: 'text', access: { update: never } }, { name: 'province', type: 'text', access: { update: never } }, { name: 'country', type: 'text', access: { update: never } },
        ] },
        { label: 'Qualifications', fields: [
          { name: 'highestQualification', type: 'text', access: { update: never } },
          { name: 'education', type: 'array', access: { update: never }, fields: [
            { name: 'kind', type: 'select', options: ['Academic', 'Professional'] }, { name: 'qualification', type: 'text' }, { name: 'institution', type: 'text' }, { name: 'fieldOfStudy', type: 'text' },
            { name: 'yearCompleted', type: 'text' }, { name: 'country', type: 'text' }, { name: 'membershipBody', type: 'text' }, { name: 'membershipNumber', type: 'text' },
          ] },
        ] },
        { label: 'Experience', fields: [
          { name: 'totalYearsExperience', type: 'number', access: { update: never } },
          { name: 'leadershipExperience', type: 'textarea', access: { update: never } },
          { name: 'experience', type: 'array', access: { update: never }, fields: [
            { name: 'employer', type: 'text' }, { name: 'position', type: 'text' }, { name: 'startDate', type: 'text' }, { name: 'endDate', type: 'text' }, { name: 'current', type: 'checkbox' },
            { name: 'responsibilities', type: 'textarea' }, { name: 'achievements', type: 'textarea' },
          ] },
        ] },
        { label: 'Declarations', fields: [
          { name: 'declarations', type: 'group', access: { update: never }, fields: [
            { name: 'accuracy', type: 'checkbox' }, { name: 'verification', type: 'checkbox' }, { name: 'privacy', type: 'checkbox' }, { name: 'falseInformation', type: 'checkbox' }, { name: 'conflictOfInterest', type: 'checkbox' },
            { name: 'conflictDetails', type: 'textarea' }, { name: 'regulatoryFitAndProper', type: 'checkbox' }, { name: 'regulatoryBackground', type: 'checkbox' }, { name: 'photoPublication', type: 'checkbox' },
          ] },
          { name: 'signatureName', type: 'text', access: { update: never } }, { name: 'signatureDate', type: 'text', access: { update: never } },
          { name: 'submittedAt', type: 'date', access: { update: never } },
          { name: 'retainUntil', type: 'date', access: { update: never }, admin: { description: 'End of the retention period set by CAREERS_RETENTION_MONTHS. Applications are not deleted automatically: HR reviews and deletes them after this date.' } },
        ] },
        { label: 'Review (staff only)', fields: [
          { name: 'internalNotes', type: 'array', labels: { singular: 'Internal note', plural: 'Internal notes' }, admin: { description: 'Never shown to the applicant.' }, fields: [
            { name: 'note', type: 'textarea', required: true, maxLength: 2000 }, { name: 'by', type: 'text', admin: { readOnly: true } }, { name: 'at', type: 'text', admin: { readOnly: true } },
          ] },
          { name: 'statusHistory', type: 'array', access: { update: never }, admin: { readOnly: true }, fields: [{ name: 'status', type: 'text' }, { name: 'at', type: 'text' }, { name: 'message', type: 'text' }] },
        ] },
      ],
    },
  ],
}

export const JobApplicationDocuments: CollectionConfig = {
  slug: 'job-application-documents',
  labels: { singular: 'Recruitment document', plural: 'Recruitment documents' },
  admin: { group: 'Careers', useAsTitle: 'filename', defaultColumns: ['filename', 'label', 'verification', 'application'] },
  // Private: no public read. Files are served only to signed-in HR staff by Payload, never from a public folder.
  access: { read: hr, create: never, update: hr, delete: hr },
  upload: {
    ...(process.env.UPLOAD_DIR ? { staticDir: path.join(process.env.UPLOAD_DIR, 'job-application-documents') } : {}),
    mimeTypes: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png'],
    modifyResponseHeaders: ({ headers }) => { headers.set('Cache-Control', 'private, no-store'); headers.set('X-Content-Type-Options', 'nosniff'); headers.set('Content-Disposition', 'attachment'); return headers },
  },
  hooks: {
    afterChange: [async ({ doc, previousDoc, operation, req }) => {
      if (operation === 'update' && previousDoc?.verification !== doc.verification) await audit(req.payload, req, 'document.verification', String(doc.label || doc.filename), `${previousDoc?.verification} → ${doc.verification}`)
    }],
  },
  fields: [
    { name: 'application', type: 'relationship', relationTo: 'job-applications', index: true, access: { update: never } },
    { name: 'vacancy', type: 'relationship', relationTo: 'vacancies', required: true, index: true, access: { update: never } },
    { name: 'draftToken', type: 'text', index: true, access: { read: never, update: never }, admin: { hidden: true } },
    { name: 'docKey', type: 'text', required: true, index: true, access: { update: never } },
    { name: 'label', type: 'text', required: true, access: { update: never } },
    { name: 'originalName', type: 'text', access: { update: never }, admin: { description: 'File name as the applicant had it.' } },
    { name: 'verification', type: 'select', defaultValue: 'Not Reviewed', options: DOC_VERIFICATION.map(value => ({ label: value, value })), access: { update: hrField }, admin: { position: 'sidebar' } },
    { name: 'reviewComment', type: 'textarea', maxLength: 1000, admin: { position: 'sidebar', description: 'Internal. Never shown to the applicant.' } },
    { name: 'requestNote', type: 'textarea', maxLength: 500, admin: { position: 'sidebar', description: 'Shown to the applicant when the document is Rejected or needs replacement. Say what is wrong and what to send.' } },
  ],
}

export const careersCollections = [Vacancies, JobApplications, JobApplicationDocuments, CareersAudit]
