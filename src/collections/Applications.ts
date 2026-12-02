import { randomInt } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { editableDraft, noField, ownerOrStaff, roleOf, staff, staffField } from './banking-access'
import { validateApplication, type ApplicationValues } from '../lib/application-validation'
import { generateAccountNumber } from '../lib/ledger'
import { notifyEmail } from '../lib/notify'
import { addNotification } from '../lib/alerts'
import { otpRequired } from '@/lib/otp'

export const Applications: CollectionConfig = {
  slug: 'applications',
  admin: { useAsTitle: 'fullName', group: 'Banking applications', defaultColumns: ['fullName', 'accountType', 'status', 'createdAt'] },
  access: {
    create: ({ req }) => req.user?.collection === 'users' && req.context.applicationMutation === true,
    read: ownerOrStaff, update: editableDraft, delete: staff,
  },
  hooks: {
    afterChange: [async ({ doc, previousDoc, req }) => {
      const owner = typeof doc.owner === 'object' ? doc.owner.id : doc.owner
      const existing = await req.payload.find({ collection: 'accounts', where: { application: { equals: doc.id } }, limit: 1, depth: 0, overrideAccess: true, req })
      let account = existing.docs[0]
      if (!account && doc.status !== 'draft' && doc.status !== 'needs-information' && doc.status !== 'declined') {
        account = await req.payload.create({
          collection: 'accounts', overrideAccess: true, req, depth: 0,
          data: { accountNumber: await generateAccountNumber(req.payload, req), owner, application: doc.id, type: doc.accountType ?? 'Everyday', status: 'pending-approval' },
        })
      }
      if (!account || previousDoc?.status === doc.status) return doc
      const next = doc.status === 'approved' && account.status === 'pending-approval' ? 'approved' : doc.status === 'declined' && account.status === 'pending-approval' ? 'declined' : null
      if (next) {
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
      if (req.user?.collection === 'admins' && data.status && data.status !== originalDoc?.status && !['super-admin', 'operations'].includes(roleOf(req) ?? '')) throw new APIError('Your role cannot change an application’s status.', 403)
      if (req.user?.collection === 'admins' && data.status === 'approved' && originalDoc?.status !== 'approved') {
        const ownerId = typeof originalDoc.owner === 'object' ? originalDoc.owner.id : originalDoc.owner
        const owner = await req.payload.findByID({ collection: 'users', id: ownerId, depth: 0, overrideAccess: true, req })
        if (otpRequired() && (!owner.emailVerifiedAt || !owner.phoneVerifiedAt)) throw new APIError('Do not approve: the applicant has not verified both their email and phone number.', 400)
        const selfies = await req.payload.count({ collection: 'application-documents', where: { and: [{ application: { equals: originalDoc.id } }, { kind: { equals: 'selfie' } }] }, overrideAccess: true, req })
        if (!selfies.totalDocs) throw new APIError('Do not approve: no selfie has been uploaded.', 400)
      }
      const errors = validateApplication(merged as ApplicationValues, submit)
      if (Object.keys(errors).length) throw new APIError(Object.values(errors)[0], 400)
      if (submit) {
        if (!originalDoc || !['draft', 'needs-information'].includes(originalDoc.status)) throw new APIError('This application has already been submitted.', 409)
        const docs = await req.payload.find({ collection: 'application-documents', overrideAccess: false, user: req.user, req, depth: 0, limit: 20, where: { application: { equals: originalDoc.id } } })
        const kinds = docs.docs.map(d => d.kind)
        if (!kinds.includes('identity') || !kinds.includes('address')) throw new APIError('Upload your identity document and proof of address before submitting.', 400)
        if (!kinds.includes('selfie')) throw new APIError('Take a selfie before submitting.', 400)
        if (!req.user) throw new APIError('Sign in as an applicant.', 403)
        const owner = await req.payload.findByID({ collection: 'users', id: req.user.id, depth: 0, overrideAccess: true, req })
        if (otpRequired() && !owner.emailVerifiedAt) throw new APIError('Confirm your email address with the code we send you before submitting.', 400)
        const phone = String(merged.phone ?? '').replace(/[ ()-]/g, '')
        if (otpRequired() && (!owner.phoneVerifiedAt || owner.verifiedPhone !== phone)) throw new APIError('Confirm your phone number with the code we send you before submitting.', 400)
        data.status = 'submitted'
        data.submittedAt = new Date().toISOString()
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
    { name: 'idType', type: 'select', options: ['NRC', 'Passport'], defaultValue: 'NRC' },
    { name: 'monthlyIncome', type: 'number', min: 0, max: 1e10 },
    { name: 'politicallyExposed', type: 'checkbox', defaultValue: false },
    { name: 'termsAccepted', type: 'checkbox', defaultValue: false },
    { name: 'privacyAccepted', type: 'checkbox', defaultValue: false },
    { name: 'applicantMessage', type: 'textarea', maxLength: 3000, access: { create: noField, update: staffField }, admin: { description: 'Customer-visible review message. Used when asking for more information.' } },
  ],
}
