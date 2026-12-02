import { APIError } from 'payload'
import { getPayloadClient } from '@/lib/payload'
import { checkOrigin, rateLimit, readJsonObject, readMultipart } from '@/lib/request-security'
import { sendEmail } from '@/lib/notify'
import { audit } from '@/collections/Careers'
import { WORK_AUTHORISATION, publishesPhoto, withSelfie } from '@/lib/careers'
import { EMAIL_RE, effectiveStatus, findVacancy, maxUploadMB, newDraftToken, newReference, publicVacancy, retentionMonths, saveDocument, str, sweepOrphans } from '@/lib/careers-server'

export const dynamic = 'force-dynamic'
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const siteBase = () => (process.env.NEXT_PUBLIC_SITE_URL || process.env.FIGMA_PUBLIC_URL || '').replace(/\/$/, '')
const TOKEN_RE = /^[a-f0-9]{32}$/

export async function GET(request: Request, { params }: { params: Promise<{ operation: string }> }) {
  const { operation } = await params
  try {
    rateLimit(request, `careers-${operation}`)
    const payload = await getPayloadClient()
    if (operation === 'vacancies') {
      const rows = await payload.find({ collection: 'vacancies', overrideAccess: true, depth: 0, limit: 200, sort: 'closingDate', where: { status: { not_equals: 'draft' } } })
      const list = rows.docs.map(v => publicVacancy(v as never)).filter(v => v.status === 'open')
      return json({ vacancies: list, draftToken: newDraftToken() })
    }
    if (operation === 'vacancy') {
      const slug = new URL(request.url).searchParams.get('slug') ?? ''
      const v = await findVacancy(payload, slug)
      if (!v) return json({ error: 'This position is not available.' }, 404)
      return json({ vacancy: publicVacancy(v, true), draftToken: newDraftToken() })
    }
    return json({ error: 'Not found.' }, 404)
  } catch (error) {
    if (error instanceof APIError && error.status < 500) return json({ error: error.message }, error.status)
    console.error(`[careers-api/${operation}]`, error)
    return json({ error: 'Careers are unavailable right now. Please try again shortly.' }, 503)
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ operation: string }> }) {
  const { operation } = await params
  try {
    checkOrigin(request)
    rateLimit(request, operation === 'track' ? 'careers-track' : operation === 'apply' ? 'careers-apply' : operation === 'track-upload' ? 'careers-track-upload' : `careers-${operation}`)
    const payload = await getPayloadClient()

    // ---- upload one document into a draft ----
    if (operation === 'upload') {
      const form = await readMultipart(request, (maxUploadMB() + 1) * 1024 * 1024)
      const slug = str(form.get('slug'), 100), docKey = str(form.get('docKey'), 60), token = str(form.get('draftToken'), 40), file = form.get('file')
      if (!TOKEN_RE.test(token)) throw new APIError('Reload the page and try again.', 400)
      if (!(file instanceof File)) throw new APIError('Choose a document to upload.', 400)
      const vacancy = await findVacancy(payload, slug)
      if (!vacancy || effectiveStatus(vacancy) !== 'open') throw new APIError('This position is no longer accepting applications.', 410)
      const spec = withSelfie(vacancy.documents ?? []).find(d => d.key === docKey)
      if (!spec) throw new APIError('That document is not part of this application.', 400)
      if (docKey === 'selfie' && !/\.(jpe?g|png)$/i.test(file.name)) throw new APIError('Take the selfie with your camera.', 400)
      void sweepOrphans(payload)
      const mine = await payload.find({ collection: 'job-application-documents', overrideAccess: true, depth: 0, limit: 60, where: { and: [{ draftToken: { equals: token } }, { application: { exists: false } }] } })
      if (mine.totalDocs >= 40 && !mine.docs.some(d => d.docKey === docKey)) throw new APIError('Too many documents for one application.', 400)
      const saved = await saveDocument(payload, { vacancyId: vacancy.id, docKey, label: spec.label, fileName: file.name, bytes: Buffer.from(await file.arrayBuffer()), draftToken: token })
      // Replacing: drop the earlier upload for this document once the new one is stored.
      for (const old of mine.docs.filter(d => d.docKey === docKey && d.id !== saved.id)) await payload.delete({ collection: 'job-application-documents', id: old.id, overrideAccess: true })
      return json({ ok: true, docKey, filename: String(saved.originalName ?? file.name), size: file.size })
    }
    if (operation === 'upload-remove') {
      const body = await readJsonObject(request)
      const token = str(body.draftToken, 40), docKey = str(body.docKey, 60)
      if (!TOKEN_RE.test(token) || !docKey) throw new APIError('Invalid request.', 400)
      await payload.delete({ collection: 'job-application-documents', overrideAccess: true, where: { and: [{ draftToken: { equals: token } }, { docKey: { equals: docKey } }, { application: { exists: false } }] } })
      return json({ ok: true })
    }

    // ---- submit the application ----
    if (operation === 'apply') {
      const body = await readJsonObject(request).catch(async () => { throw new APIError('Send JSON data.', 415) })
      return await submit(payload, body)
    }

    // ---- track ----
    if (operation === 'track' || operation === 'track-upload') {
      const isUpload = operation === 'track-upload'
      const form = isUpload ? await readMultipart(request, (maxUploadMB() + 1) * 1024 * 1024) : null
      const body = isUpload ? null : await readJsonObject(request)
      const get = (k: string) => str(form ? form.get(k) : body?.[k], 200)
      const reference = get('reference').toUpperCase(), email = get('email').toLowerCase()
      if (!/^MB-\d{4}-[A-Z0-9]{6}$/.test(reference) || !EMAIL_RE.test(email)) throw new APIError('Enter your application reference and the email address you applied with.', 400)
      const found = await payload.find({ collection: 'job-applications', overrideAccess: true, depth: 0, limit: 1, where: { reference: { equals: reference } } })
      const app = found.docs[0]
      // One generic answer for "no such reference" and "wrong email", so references cannot be probed.
      if (!app || String(app.email).toLowerCase() !== email) throw new APIError('We could not find an application with that reference and email address.', 404)
      const vacancy = await payload.findByID({ collection: 'vacancies', id: typeof app.vacancy === 'object' ? app.vacancy.id : app.vacancy, overrideAccess: true, depth: 0 })
      if (isUpload) {
        if (['Successful', 'Unsuccessful'].includes(app.status ?? '')) throw new APIError('This application is closed to new documents.', 409)
        const docKey = get('docKey'), file = form!.get('file')
        const spec = withSelfie(vacancy.documents ?? []).find(d => d.key === docKey)
        if (!spec || !(file instanceof File)) throw new APIError('Choose the document and the file.', 400)
        const saved = await saveDocument(payload, { vacancyId: vacancy.id, docKey, label: spec.label, fileName: file.name, bytes: Buffer.from(await file.arrayBuffer()), applicationId: app.id })
        await audit(payload, undefined, 'document.added-by-applicant', reference, spec.label)
        void saved
      }
      const docs = await payload.find({ collection: 'job-application-documents', overrideAccess: true, depth: 0, limit: 100, where: { application: { equals: app.id } } })
      const latest = new Map<string, (typeof docs.docs)[number]>()
      for (const d of docs.docs) { const cur = latest.get(d.docKey); if (!cur || d.createdAt > cur.createdAt) latest.set(d.docKey, d) }
      const specs = withSelfie(vacancy.documents ?? [])
      return json({
        application: {
          reference: app.reference, vacancyTitle: app.vacancyTitle, jobReference: app.jobReference, status: app.status, submittedAt: app.submittedAt, message: app.publicMessage ?? '',
          interview: app.status === 'Interview Scheduled' ? app.interviewDetails ?? '' : '',
          history: (app.statusHistory ?? []).map(h => ({ status: h.status, at: h.at })),
          documents: specs.map(s => {
            const d = latest.get(s.key)
            const action = d && ['Rejected', 'Replacement Required'].includes(d.verification ?? '')
            return { key: s.key, label: s.label, requirement: s.requirement, uploaded: !!d, verification: d?.verification ?? null, note: action ? d?.requestNote ?? '' : '' }
          }),
          canAddDocuments: !['Successful', 'Unsuccessful'].includes(app.status ?? ''),
          maxUploadMB: maxUploadMB(),
        },
      })
    }
    return json({ error: 'Not found.' }, 404)
  } catch (error) {
    if (error instanceof APIError && error.status < 500) return json({ error: error.message, ...(error.data ? { errors: error.data } : {}) }, error.status)
    console.error(`[careers-api/${operation}]`, error)
    return json({ error: 'We could not complete that. Please try again.' }, 503)
  }
}

async function submit(payload: Awaited<ReturnType<typeof getPayloadClient>>, body: Record<string, unknown>) {
  const errors: Record<string, string> = {}
  const slug = str(body.slug, 100), token = str(body.draftToken, 40)
  if (!TOKEN_RE.test(token)) throw new APIError('Reload the page and try again.', 400)
  const vacancy = await findVacancy(payload, slug)
  if (!vacancy) throw new APIError('This position is not available.', 404)
  if (effectiveStatus(vacancy) !== 'open') throw new APIError('This position has closed and no longer accepts applications.', 410)

  const p = (body.personal ?? {}) as Record<string, unknown>
  const person = {
    firstName: str(p.firstName, 80), middleName: str(p.middleName, 80), surname: str(p.surname, 80), email: str(p.email, 254).toLowerCase(), phone: str(p.phone, 30), altPhone: str(p.altPhone, 30),
    dateOfBirth: str(p.dateOfBirth, 10), nationality: str(p.nationality, 80), idNumber: str(p.idNumber, 40), workAuthorisation: str(p.workAuthorisation, 60),
    address: str(p.address, 200), city: str(p.city, 80), province: str(p.province, 80), country: str(p.country, 80),
  }
  if (!person.firstName) errors['personal.firstName'] = 'Enter your first name.'
  if (!person.surname) errors['personal.surname'] = 'Enter your surname.'
  if (!EMAIL_RE.test(person.email)) errors['personal.email'] = 'Enter a valid email address.'
  if (!/^\+?[0-9 ()\-]{7,20}$/.test(person.phone)) errors['personal.phone'] = 'Enter a mobile number, for example +260 955 548 500.'
  if (person.altPhone && !/^\+?[0-9 ()\-]{7,20}$/.test(person.altPhone)) errors['personal.altPhone'] = 'Enter a valid number or leave this empty.'
  if (!person.nationality) errors['personal.nationality'] = 'Enter your nationality.'
  if (!person.idNumber) errors['personal.idNumber'] = 'Enter your NRC or passport number.'
  if (!person.address) errors['personal.address'] = 'Enter your residential address.'
  if (!person.city) errors['personal.city'] = 'Enter your town or city.'
  if (!person.country) errors['personal.country'] = 'Enter your country.'
  if (person.dateOfBirth && (!/^\d{4}-\d{2}-\d{2}$/.test(person.dateOfBirth) || Number.isNaN(Date.parse(person.dateOfBirth)))) errors['personal.dateOfBirth'] = 'Use the date picker.'
  if (!(WORK_AUTHORISATION as readonly string[]).includes(person.workAuthorisation)) errors['personal.workAuthorisation'] = 'Tell us whether you are authorised to work in Zambia.'

  const education = (Array.isArray(body.education) ? body.education : []).slice(0, 12).map(x => {
    const e = (x ?? {}) as Record<string, unknown>
    return { kind: (str(e.kind, 12) === 'Professional' ? 'Professional' : 'Academic') as 'Professional' | 'Academic', qualification: str(e.qualification, 160), institution: str(e.institution, 160), fieldOfStudy: str(e.fieldOfStudy, 160), yearCompleted: str(e.yearCompleted, 4), country: str(e.country, 80), membershipBody: str(e.membershipBody, 160), membershipNumber: str(e.membershipNumber, 60) }
  }).filter(e => e.qualification || e.institution)
  if (!education.some(e => e.kind === 'Academic' && e.qualification && e.institution)) errors.education = 'Add at least one academic qualification with the institution.'
  if (education.some(e => e.yearCompleted && !/^(19|20)\d{2}$/.test(e.yearCompleted))) errors.education = 'Enter the year completed as four digits, for example 2021.'

  const graduate = vacancy.category === 'graduate'
  const experience = (Array.isArray(body.experience) ? body.experience : []).slice(0, 20).map(x => {
    const e = (x ?? {}) as Record<string, unknown>
    return { employer: str(e.employer, 160), position: str(e.position, 160), startDate: str(e.startDate, 10), endDate: str(e.endDate, 10), current: e.current === true, responsibilities: str(e.responsibilities, 1500), achievements: str(e.achievements, 1500) }
  }).filter(e => e.employer || e.position)
  if (!graduate && vacancy.minExperienceYears && !experience.length) errors.experience = 'Add your current or most recent employment.'
  const years = Number(body.totalYearsExperience)
  const totalYearsExperience = Number.isFinite(years) && years >= 0 && years <= 60 ? years : 0
  if (!graduate && vacancy.minExperienceYears && totalYearsExperience < 0) errors.totalYearsExperience = 'Enter your years of experience.'

  const decl = (body.declarations ?? {}) as Record<string, unknown>
  const declarations = {
    accuracy: decl.accuracy === true, verification: decl.verification === true, privacy: decl.privacy === true, falseInformation: decl.falseInformation === true, conflictOfInterest: decl.conflictOfInterest === true,
    conflictDetails: str(decl.conflictDetails, 1000), regulatoryFitAndProper: decl.regulatoryFitAndProper === true, regulatoryBackground: decl.regulatoryBackground === true, photoPublication: decl.photoPublication === true,
  }
  for (const k of ['accuracy', 'verification', 'privacy', 'falseInformation', 'conflictOfInterest'] as const) if (!declarations[k]) errors[`declarations.${k}`] = 'You must accept this to apply.'
  if (publishesPhoto(vacancy.category) && !declarations.photoPublication) errors['declarations.photoPublication'] = 'You must agree for this position, or choose a different one.'
  if (vacancy.regulated) for (const k of ['regulatoryFitAndProper', 'regulatoryBackground'] as const) if (!declarations[k]) errors[`declarations.${k}`] = 'You must accept this to apply for this position.'

  const sig = str(body.signatureName, 160)
  if (sig.length < 3 || !sig.toLowerCase().includes(person.surname.toLowerCase()) || !sig.toLowerCase().includes(person.firstName.toLowerCase())) errors.signatureName = 'Type your full name exactly as you gave it above, as your digital signature.'

  // Mandatory documents must all be present.
  const uploaded = await payload.find({ collection: 'job-application-documents', overrideAccess: true, depth: 0, limit: 100, where: { and: [{ draftToken: { equals: token } }, { application: { exists: false } }, { vacancy: { equals: vacancy.id } }] } })
  const have = new Set(uploaded.docs.map(d => d.docKey))
  const missing = withSelfie(vacancy.documents ?? []).filter(d => d.requirement === 'mandatory' && !have.has(d.key)).map(d => d.label)
  if (missing.length) errors.documents = `Upload the mandatory documents: ${missing.join('; ')}.`

  if (Object.keys(errors).length) throw new APIError('Please correct the highlighted details.', 400, errors)

  const duplicate = await payload.count({ collection: 'job-applications', overrideAccess: true, where: { and: [{ vacancy: { equals: vacancy.id } }, { email: { equals: person.email } }, { status: { not_equals: 'Unsuccessful' } }] } })
  if (duplicate.totalDocs) throw new APIError('An application from this email address already exists for this position. Use "Track your application" to follow it.', 409)

  const now = new Date()
  const retain = new Date(now); retain.setUTCMonth(retain.getUTCMonth() + retentionMonths())
  type Made = { id: number | string; reference: string }
  let created: Made | null = null
  for (let attempt = 0; attempt < 6 && !created; attempt++) {
    try {
      created = await payload.create({
        collection: 'job-applications', overrideAccess: true, depth: 0,
        data: {
          reference: newReference(now), vacancy: vacancy.id as number, vacancyTitle: vacancy.title, jobReference: vacancy.reference ?? '', status: 'Application Received',
          ...person, fullName: [person.firstName, person.middleName, person.surname].filter(Boolean).join(' '), workAuthorisation: person.workAuthorisation as (typeof WORK_AUTHORISATION)[number],
          highestQualification: str(body.highestQualification, 200), education, experience, totalYearsExperience, leadershipExperience: str(body.leadershipExperience, 1500),
          declarations, signatureName: sig, signatureDate: now.toISOString().slice(0, 10), submittedAt: now.toISOString(), retainUntil: retain.toISOString(),
          statusHistory: [{ status: 'Application Received', at: now.toISOString(), message: '' }],
        },
      }) as unknown as Made
    } catch (error) {
      if (attempt === 5 || !/unique|duplicate|constraint/i.test(String((error as Error)?.message))) throw error
    }
  }
  if (!created) throw new APIError('Could not create the application.', 503)
  for (const d of uploaded.docs) await payload.update({ collection: 'job-application-documents', id: d.id, overrideAccess: true, data: { application: created.id as number, draftToken: null } })
  await audit(payload, undefined, 'application.submitted', created.reference, vacancy.title)

  let emailSent = false
  try {
    await sendEmail({ to: person.email, subject: `Application received: ${vacancy.title} (${created.reference})`, text: [
      `Dear ${person.firstName},`, '', `Thank you for applying for ${vacancy.title} (${vacancy.reference}) at Manshya Bank.`, `Your application reference is ${created.reference}.`, '',
      `Your application has been received and will be reviewed by our Human Resources team. Receiving it is not a decision. You can follow its progress at ${siteBase()}/careers/track-application using this reference and your email address.`, '',
      'Manshya Bank Human Resources', 'VINK Group Pty Ltd'].join('\n') })
    emailSent = true
  } catch { /* email is not configured or failed; the reference is shown on screen */ }
  const hrTo = (process.env.CAREERS_HR_EMAIL ?? '').trim()
  if (hrTo) { try { await sendEmail({ to: hrTo, subject: `New application ${created.reference}: ${vacancy.title}`, text: `${person.firstName} ${person.surname} applied for ${vacancy.title} (${vacancy.reference}). Review it in the admin panel under Careers.` }) } catch { /* best effort */ } }
  return json({ ok: true, reference: created.reference, submittedAt: now.toISOString(), emailSent, title: vacancy.title })
}
