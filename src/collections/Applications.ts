import { randomInt } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { editableDraft, noField, ownerOrStaff, staff, staffField } from './banking-access'
import { validateApplication, type ApplicationValues } from '../lib/application-validation'

export const Applications: CollectionConfig = {
  slug: 'applications',
  admin: { useAsTitle: 'fullName', group: 'Banking applications', defaultColumns: ['fullName', 'accountType', 'status', 'createdAt'] },
  access: {
    create: ({ req }) => req.user?.collection === 'users' && req.context.applicationMutation === true,
    read: ownerOrStaff, update: editableDraft, delete: staff,
  },
  hooks: {
    beforeValidate: [async ({ data, operation, originalDoc, req }) => {
      if (!data) return data
      if (operation === 'create') {
        if (req.user?.collection !== 'users') throw new APIError('Sign in as an applicant.', 403)
        data.owner = req.user.id
        data.status = 'draft'
      }
      const merged = { ...originalDoc, ...data }
      const submit = req.context.submitApplication === true
      const errors = validateApplication(merged as ApplicationValues, submit)
      if (Object.keys(errors).length) throw new APIError(Object.values(errors)[0], 400)
      if (submit) {
        if (!originalDoc || !['draft', 'needs-information'].includes(originalDoc.status)) throw new APIError('This application has already been submitted.', 409)
        const docs = await req.payload.find({ collection: 'application-documents', overrideAccess: false, user: req.user, req, depth: 0, limit: 20, where: { application: { equals: originalDoc.id } } })
        const kinds = docs.docs.map(d => d.kind)
        if (!kinds.includes('identity') || !kinds.includes('address')) throw new APIError('Upload your identity document and proof of address before submitting.', 400)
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
