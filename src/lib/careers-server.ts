import 'server-only'
import { randomInt, randomBytes } from 'node:crypto'
import { APIError, type Payload } from 'payload'
import { CATEGORY_LABELS, UPLOAD_FORMATS_TEXT, lines, uploadLimitMB, withSelfie, type CareerCategory, type DocSpec } from './careers'

export const maxUploadMB = () => uploadLimitMB(process.env.CAREERS_MAX_UPLOAD_MB)
export const retentionMonths = () => { const n = Number(process.env.CAREERS_RETENTION_MONTHS); return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 12 }

type VacancyDoc = {
  id: number | string; slug: string; reference?: string | null; title: string; status?: string | null; demonstration?: boolean | null; category: string; department: string; employmentType: string; location: string
  minExperience: string; minExperienceYears?: number | null; closingDate?: string | null; regulated?: boolean | null; summary: string; about?: string | null; responsibilities?: string | null; academic?: string | null
  professional?: string | null; experienceRequirements?: string | null; skills?: string | null; additional?: string | null; applicationInstructions?: string | null
  documents?: { key: string; label: string; description?: string | null; requirement: string }[] | null
}

/** A vacancy accepts applications only while it is Open and its closing date has not passed. */
export function effectiveStatus(v: Pick<VacancyDoc, 'status' | 'closingDate'>): 'open' | 'closed' | 'draft' {
  if (v.status === 'draft' || !v.status) return 'draft'
  if (v.status === 'closed') return 'closed'
  if (v.closingDate && new Date(v.closingDate).getTime() + 86_400_000 <= Date.now()) return 'closed'
  return 'open'
}

export function publicVacancy(v: VacancyDoc, detail = false) {
  const base = {
    slug: v.slug, reference: v.reference ?? '', title: v.title, category: v.category, categoryLabel: CATEGORY_LABELS[v.category as CareerCategory] ?? v.category, department: v.department,
    employmentType: v.employmentType, location: v.location, minExperience: v.minExperience, minExperienceYears: v.minExperienceYears ?? 0, closingDate: v.closingDate ?? null,
    status: effectiveStatus(v) as 'open' | 'closed', summary: v.summary, regulated: !!v.regulated, demonstration: !!v.demonstration,
  }
  if (!detail) return base
  return {
    ...base, about: v.about ?? '', responsibilities: lines(v.responsibilities), academic: lines(v.academic), professional: lines(v.professional), experienceRequirements: lines(v.experienceRequirements),
    skills: lines(v.skills), additional: lines(v.additional), applicationInstructions: v.applicationInstructions ?? '', maxUploadMB: maxUploadMB(), formats: UPLOAD_FORMATS_TEXT,
    documents: withSelfie((v.documents ?? []).map(d => ({ key: d.key, label: d.label, description: d.description ?? '', requirement: d.requirement as DocSpec['requirement'] }))),
    photoPublication: v.category === 'board' || v.category === 'executive',
  }
}

export async function findVacancy(payload: Payload, slug: string): Promise<VacancyDoc | null> {
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return null
  const found = await payload.find({ collection: 'vacancies', overrideAccess: true, depth: 0, limit: 1, where: { slug: { equals: slug } } })
  const v = found.docs[0] as unknown as VacancyDoc | undefined
  return v && effectiveStatus(v) !== 'draft' ? v : null
}

/** Reference such as MB-2026-K7M4QX. Letters and digits that are easy to read out, drawn with a secure random source. */
export function newReference(now = new Date()) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let tail = ''
  for (let i = 0; i < 6; i++) tail += alphabet[randomInt(alphabet.length)]
  return `MB-${now.getUTCFullYear()}-${tail}`
}
export const newDraftToken = () => randomBytes(16).toString('hex')

// ---------- uploaded files ----------
const EXT_MIME: Record<string, string> = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }

/**
 * Checks the extension, the declared type and the file's own signature, and rejects files that carry active content.
 * This is a defence against disguised and obviously unsafe files. It is NOT an antivirus scan: see SECURITY-AND-OPERATIONS.md.
 */
export function checkFile(name: string, bytes: Buffer, limitMB: number) {
  if (bytes.length === 0) throw new APIError('The file is empty.', 400)
  if (bytes.length > limitMB * 1024 * 1024) throw new APIError(`Each document can be up to ${limitMB} MB.`, 413)
  const ext = (name.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1]) ?? ''
  const mime = EXT_MIME[ext]
  if (!mime) throw new APIError(`Upload a ${UPLOAD_FORMATS_TEXT} file.`, 400)
  const head = bytes.subarray(0, 8)
  const text = bytes.toString('latin1')
  const ok = (ext === 'pdf' && bytes.subarray(0, 5).toString() === '%PDF-') ||
    (ext === 'png' && head.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    ((ext === 'jpg' || ext === 'jpeg') && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
    (ext === 'doc' && head.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) ||
    (ext === 'docx' && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4 && text.includes('word/'))
  if (!ok) throw new APIError(`The file contents do not match a ${ext.toUpperCase()} file. Save it again from your application and retry.`, 400)
  if (ext === 'pdf' && /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA)\b/.test(text)) throw new APIError('This PDF contains scripts or embedded content and cannot be accepted. Print it to a new PDF and upload that.', 400)
  if (ext === 'docx' && /vbaProject\.bin/i.test(text)) throw new APIError('Documents containing macros cannot be accepted. Save a copy without macros.', 400)
  return { ext, mime }
}

export async function saveDocument(payload: Payload, opts: { vacancyId: number | string; docKey: string; label: string; fileName: string; bytes: Buffer; draftToken?: string; applicationId?: number | string }) {
  const { ext, mime } = checkFile(opts.fileName, opts.bytes, maxUploadMB())
  const stored = `${opts.docKey}-${randomBytes(6).toString('hex')}.${ext}`
  return payload.create({
    collection: 'job-application-documents', overrideAccess: true, depth: 0,
    data: { vacancy: opts.vacancyId as number, docKey: opts.docKey, label: opts.label, originalName: opts.fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 120), verification: 'Not Reviewed', ...(opts.draftToken ? { draftToken: opts.draftToken } : {}), ...(opts.applicationId ? { application: opts.applicationId as number } : {}) },
    file: { data: opts.bytes, mimetype: mime, name: stored, size: opts.bytes.length },
  })
}

/** Removes uploads that were never attached to a submitted application (older than two days). */
export async function sweepOrphans(payload: Payload) {
  try {
    const cutoff = new Date(Date.now() - 2 * 86_400_000).toISOString()
    await payload.delete({ collection: 'job-application-documents', overrideAccess: true, where: { and: [{ application: { exists: false } }, { createdAt: { less_than: cutoff } }] } })
  } catch { /* housekeeping only */ }
}

// ---------- input cleaning ----------
export const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '')
export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
