import { randomInt } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { editableDraft, noField, roleOf, staff, staffField, isStaff, ownerOrRoles, CUSTOMER_SERVICE, superAdminOnly } from './banking-access'
import { validateApplication, type ApplicationValues } from '../lib/application-validation'
import { generateAccountNumber } from '../lib/ledger'
import { notifyEmail } from '../lib/notify'
import { addNotification } from '../lib/alerts'
import { otpRequired } from '@/lib/otp'
import { documentLabels, requiredDocuments, riskProfile } from '../lib/kyc'
import { JURISDICTION_INFO, jurisdictionOf } from '../lib/currency'
import { sanctionsMatches, screenCustomer } from '../lib/compliance'
import { addressProofProblem, nextReviewDue } from '../lib/kyc'

export const Applications: CollectionConfig = {
  slug: 'applications',
  admin: { useAsTitle: 'fullName', group: 'Banking applications', defaultColumns: ['fullName', 'accountType', 'status', 'createdAt'] },
  access: {
    create: ({ req }) => req.user?.collection === 'users' && req.context.applicationMutation === true,
    read: ownerOrRoles(...CUSTOMER_SERVICE), update: editableDraft, delete: superAdminOnly,
  },
  hooks: {
    afterChange: [async ({ doc, previousDoc, req }) => {
      const owner = typeof doc.owner === 'object' ? doc.owner.id : doc.owner
      const existing = await req.payload.find({ collection: 'accounts', where: { application: { equals: doc.id } }, limit: 1, depth: 0, overrideAccess: true, req })
      let account = existing.docs[0]
      if (!account && doc.status !== 'draft' && doc.status !== 'needs-information' && doc.status !== 'declined') {
        // The applicant's country is fixed from submission: it decides the rules, limits and the first account's currency.
        const jurisdiction = jurisdictionOf(doc.jurisdiction)
        await req.payload.update({ collection: 'users', id: owner, req, depth: 0, overrideAccess: true, data: { jurisdiction } })
        account = await req.payload.create({
          collection: 'accounts', overrideAccess: true, req, depth: 0,
          data: { accountNumber: await generateAccountNumber(req.payload, req), owner, application: doc.id, type: doc.accountType ?? 'Everyday', status: 'pending-approval', currency: JURISDICTION_INFO[jurisdiction].homeCurrency },
        })
      }
      if (!account || previousDoc?.status === doc.status) return doc
      const next = doc.status === 'approved' && account.status === 'pending-approval' ? 'approved' : doc.status === 'declined' && account.status === 'pending-approval' ? 'declined' : null
      if (next) {
        // The customer's country (rules, limits, currencies) is the one they applied under.
        // The customer's risk rating and first periodic review date start at approval.
        if (next === 'approved') await req.payload.update({ collection: 'users', id: owner, req, depth: 0, overrideAccess: true, data: { jurisdiction: jurisdictionOf(doc.jurisdiction), riskRating: doc.riskRating ?? 'low', kycReviewDue: nextReviewDue(doc.riskRating) } })
        await req.payload.update({ collection: 'accounts', id: account.id, data: { status: next }, overrideAccess: true, req, depth: 0, context: { ledger: true } })
        await addNotification(req.payload, req, owner, next === 'approved' ? 'Account approved' : 'Application update', next === 'approved' ? `Your account ${account.accountNumber} is approved. Make your first deposit to activate it.` : 'We could not approve your application. Call +260 955 548 500 for details.', 'account')
        const user = await req.payload.findByID({ collection: 'users', id: owner, depth: 0, overrideAccess: true, req })
        if (user.email) void notifyEmail(user.email, next === 'approved' ? 'Manshya: your account is approved' : 'Manshya: update on your application', next === 'approved'
          ? `Good news: your application was approved. Your account number is ${account.accountNumber}. Make your first deposit to activate it, then sign in to use your account.`
          : 'We could not approve your application. Sign in or call +260 955 548 500 for details.')
        // Applicants who applied on WhatsApp also get a short chat message. Best effort: it never blocks the decision.
        if (doc.channel === 'whatsapp') void import('../lib/whatsapp-handler').then(m => m.notifyDecision(req.payload, doc.id, next === 'approved' ? 'Manshya Bank: your application has been approved. Make your first deposit to activate your account, then sign in online. Call +260 955 548 500 if you need help.' : 'Manshya Bank: we could not approve your application. Call +260 955 548 500 for details.'))
      }
      return doc
    }],
    beforeValidate: [async ({ data, operation, originalDoc, req }) => {
      if (!data) return data
      if (operation === 'create') {
        if (req.user?.collection !== 'users') throw new APIError('Sign in as an applicant.', 403)
        data.owner = req.user.id
        data.status = 'draft'
      }
      const merged = { ...originalDoc, ...data }
      const submit = req.context.submitApplication === true
      if (isStaff(req) && data.status && data.status !== originalDoc?.status && !['super-admin', 'operations'].includes(roleOf(req) ?? '')) throw new APIError('Your role cannot change an application’s status.', 403)
      if (isStaff(req) && data.status === 'approved' && originalDoc?.status !== 'approved') {
        const ownerId = typeof originalDoc.owner === 'object' ? originalDoc.owner.id : originalDoc.owner
        const owner = await req.payload.findByID({ collection: 'users', id: ownerId, depth: 0, overrideAccess: true, req })
        if (otpRequired() && (!owner.emailVerifiedAt || !owner.phoneVerifiedAt)) throw new APIError('Do not approve: the applicant has not verified both their email and phone number.', 400)
        const selfies = await req.payload.count({ collection: 'application-documents', where: { and: [{ application: { equals: originalDoc.id } }, { kind: { equals: 'selfie' } }] }, overrideAccess: true, req })
        if (!selfies.totalDocs) throw new APIError('Do not approve: no selfie has been uploaded.', 400)
        // Sanctions: screen the applicant again now; any open or confirmed match stops the approval.
        await screenCustomer(req.payload, req, ownerId)
        const hits = await req.payload.count({ collection: 'screening-hits', req, overrideAccess: true, where: { and: [{ user: { equals: ownerId } }, { status: { in: ['open', 'confirmed'] } }] } })
        if (hits.totalDocs) throw new APIError('Do not approve: the applicant matches the sanctions list. Compliance must clear the match first.', 409)
        // Beneficial owners are screened too; a match stops approval until compliance has dealt with it (cleared names are
        // removed from the declaration only by the applicant resubmitting, or the entry is deactivated by compliance).
        for (const o of (originalDoc.beneficialOwners ?? []) as { fullName?: string | null }[]) {
          if (o.fullName && (await sanctionsMatches(req.payload, req, o.fullName)).length) throw new APIError(`Do not approve: beneficial owner ${o.fullName} matches the sanctions list. Refer to compliance.`, 409)
        }
        // High risk (a politically exposed person, or several risk factors) needs enhanced due diligence signed off by
        // compliance, and the approver must be a different person from the compliance officer who signed it off.
        if (originalDoc.riskRating === 'high') {
          if (originalDoc.eddStatus !== 'approved') throw new APIError('Do not approve: this is a high-risk applicant. Compliance must complete enhanced due diligence first.', 409)
          if (String(typeof originalDoc.eddBy === 'object' ? originalDoc.eddBy?.id : originalDoc.eddBy) === String(req.user.id)) throw new APIError('A different staff member must approve the application from the one who completed enhanced due diligence.', 403)
        }
        // Documents: staff must have accepted each required document, and the proof of address must be current.
        const verified = await req.payload.find({ collection: 'application-documents', req, depth: 0, limit: 50, pagination: false, overrideAccess: true, where: { and: [{ application: { equals: originalDoc.id } }, { verificationStatus: { equals: 'accepted' } }] } })
        const accepted = new Set(verified.docs.map(d => d.kind))
        const notAccepted = requiredDocuments(String(originalDoc.accountType ?? 'Everyday')).filter(k => k !== 'selfie' && !accepted.has(k as never))
        if (notAccepted.length) throw new APIError(`Do not approve: check and accept ${notAccepted.map(k => documentLabels[k].toLowerCase()).join(', ')} first.`, 409)
        const addressProblems = verified.docs.filter(d => d.kind === 'address').map(d => addressProofProblem(d.documentDate))
        if (!addressProblems.some(p => p === null)) throw new APIError(`Do not approve: ${addressProblems[0] ?? 'no current proof of address.'}`, 409)
      }
      // Risk and sign-off fields are written only by these hooks, never from submitted data.
      for (const k of ['eddBy', 'eddAt', 'riskScore', 'riskRating', 'riskFactors'] as const) if (k in data) data[k] = originalDoc?.[k] ?? null
      // Enhanced due diligence is recorded by compliance only, once, on a submitted high-risk application.
      if (operation === 'update' && data.eddStatus !== undefined && data.eddStatus !== originalDoc?.eddStatus) {
        if (!isStaff(req) || !['super-admin', 'compliance'].includes(roleOf(req) ?? '')) throw new APIError('Only compliance can record enhanced due diligence.', 403)
        if (originalDoc?.eddStatus !== 'required' || !['approved', 'declined'].includes(String(data.eddStatus))) throw new APIError('Enhanced due diligence is recorded once, on a high-risk application.', 409)
        if (String(data.eddNote ?? '').trim().length < 20) throw new APIError('Record what was checked (source of wealth, adverse media, senior management sign-off), at least 20 characters.', 400)
        data.eddBy = req.user.id
        data.eddAt = new Date().toISOString()
      }
      const errors = validateApplication(merged as ApplicationValues, submit)
      if (Object.keys(errors).length) throw new APIError(Object.values(errors)[0], 400)
      if (submit) {
        if (!originalDoc || !['draft', 'needs-information'].includes(originalDoc.status)) throw new APIError('This application has already been submitted.', 409)
        const docs = await req.payload.find({ collection: 'application-documents', overrideAccess: false, user: req.user, req, depth: 0, limit: 20, where: { application: { equals: originalDoc.id } } })
        const kinds = docs.docs.map(d => d.kind)
        const missing = requiredDocuments(String(merged.accountType ?? 'Everyday')).filter(k => !kinds.includes(k as never))
        if (missing.includes('selfie') && missing.length === 1) throw new APIError('Take a selfie before submitting.', 400)
        if (missing.length) throw new APIError(`Upload before submitting: ${missing.filter(k => k !== 'selfie').map(k => documentLabels[k].toLowerCase()).join(', ')}${missing.includes('selfie') ? ', and take a selfie' : ''}.`, 400)
        if (!req.user) throw new APIError('Sign in as an applicant.', 403)
        const owner = await req.payload.findByID({ collection: 'users', id: req.user.id, depth: 0, overrideAccess: true, req })
        if (otpRequired() && !owner.emailVerifiedAt) throw new APIError('Confirm your email address with the code we send you before submitting.', 400)
        const phone = String(merged.phone ?? '').replace(/[ ()-]/g, '')
        if (otpRequired() && (!owner.phoneVerifiedAt || owner.verifiedPhone !== phone)) throw new APIError('Confirm your phone number with the code we send you before submitting.', 400)
        data.status = 'submitted'
        data.submittedAt = new Date().toISOString()
        // Customer risk rating, worked out now from what was declared; high risk needs enhanced due diligence.
        const risk = riskProfile({ jurisdiction: jurisdictionOf(merged.jurisdiction), accountType: merged.accountType, nationality: merged.nationality, politicallyExposed: merged.politicallyExposed === true, sourceOfFunds: merged.sourceOfFunds, employment: merged.employment, monthlyIncome: Number(merged.monthlyIncome ?? 0), beneficialOwners: merged.accountType === 'Business' ? merged.beneficialOwners : [] })
        data.riskScore = risk.score
        data.riskRating = risk.rating
        data.riskFactors = risk.factors.join('\n') || 'None'
        data.eddStatus = risk.rating === 'high' ? 'required' : 'not-required'
        data.demoAccountNumber = originalDoc.demoAccountNumber || `MSH-${randomInt(1000000000, 10000000000)}`
      }
      return data
    }],
  },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, unique: true, index: true, access: { create: noField, update: noField } },
    { name: 'status', type: 'select', defaultValue: 'draft', options: ['draft', 'submitted', 'under-review', 'needs-information', 'approved', 'declined'], access: { create: noField, update: staffField } },
    { name: 'demoAccountNumber', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Application reference. This is not a bank account number.' } },
    { name: 'channel', type: 'select', defaultValue: 'web', options: ['web', 'whatsapp'], index: true, access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Where the application was started.' } },
    { name: 'submittedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'accountType', type: 'select', options: ['Everyday', 'Savings', 'Business'], defaultValue: 'Everyday' },
    ...['fullName', 'phone', 'birthDate', 'nationality', 'idNumber', 'address', 'city', 'province', 'employment', 'sourceOfFunds'].map(name => ({ name, type: 'text' as const, maxLength: 250 })),
    { name: 'idType', type: 'select', options: ['NRC', 'SA ID', 'Passport'], defaultValue: 'NRC' },
    { name: 'jurisdiction', type: 'select', defaultValue: 'ZM', index: true, options: [{ label: 'Zambia', value: 'ZM' }, { label: 'South Africa', value: 'ZA' }], admin: { description: 'The country whose rules apply: identity documents, phone, provinces, currency, limits and reporting.' } },
    { name: 'sourceOfWealth', type: 'textarea', maxLength: 500, admin: { description: 'Required from politically exposed persons.' } },
    { name: 'beneficialOwners', type: 'array', maxRows: 10, admin: { description: 'Business applications: everyone who owns 25% or more, or controls the business. Each is screened against the sanctions list at approval.', condition: d => d?.accountType === 'Business' }, fields: [
      { name: 'fullName', type: 'text', maxLength: 120 },
      { name: 'nationality', type: 'text', maxLength: 120 },
      { name: 'idType', type: 'select', options: ['NRC', 'SA ID', 'Passport'] },
      { name: 'idNumber', type: 'text', maxLength: 120 },
      { name: 'birthDate', type: 'text', maxLength: 10 },
      { name: 'ownershipPercent', type: 'number', min: 0, max: 100 },
      { name: 'control', type: 'select', options: [{ label: 'Shareholder', value: 'shareholder' }, { label: 'Director', value: 'director' }, { label: 'Other control', value: 'other-control' }] },
      { name: 'politicallyExposed', type: 'checkbox', defaultValue: false },
    ] },
    { name: 'riskScore', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'riskRating', type: 'select', index: true, options: ['low', 'medium', 'high'], access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'Worked out when the application is submitted.' } },
    { name: 'riskFactors', type: 'textarea', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'eddStatus', label: 'Enhanced due diligence', type: 'select', defaultValue: 'not-required', index: true, options: ['not-required', 'required', 'approved', 'declined'], access: { create: noField, update: staffField }, admin: { position: 'sidebar', description: 'Compliance only. A high-risk application cannot be approved until this is approved.' } },
    { name: 'eddNote', type: 'textarea', maxLength: 2000, access: { create: noField, update: staffField }, admin: { description: 'Compliance: what was checked (source of wealth, adverse media, senior management sign-off).' } },
    { name: 'eddBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'eddAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'monthlyIncome', type: 'number', min: 0, max: 1e10 },
    { name: 'politicallyExposed', type: 'checkbox', defaultValue: false },
    { name: 'termsAccepted', type: 'checkbox', defaultValue: false },
    { name: 'privacyAccepted', type: 'checkbox', defaultValue: false },
    { name: 'applicantMessage', type: 'textarea', maxLength: 3000, access: { create: noField, update: staffField }, admin: { description: 'Customer-visible review message. Used when asking for more information.' } },
  ],
}
