import type { CollectionConfig } from 'payload'
import { hasRoleField, noField } from './banking-access'
import { kycLevels, logCompliance, screenCustomer } from '../lib/compliance'

export const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email', group: 'Banking applications' },
  auth: {
    tokenExpiration: 60 * 60 * 2, maxLoginAttempts: 5, lockTime: 10 * 60 * 1000,
  },
  access: {
    admin: () => false,
    create: ({ req }) => req.user?.collection === 'admins' || req.context.publicSignup === true,
    read: ({ req }) => req.user?.collection === 'admins' ? true : req.user?.collection === 'users' ? { id: { equals: req.user.id } } : false,
    update: ({ req }) => req.user?.collection === 'admins' ? true : req.user?.collection === 'users' && req.context.accountMutation === true ? { id: { equals: req.user.id } } : false,
    delete: ({ req }) => req.user?.collection === 'admins',
  },
  hooks: {
    beforeChange: [({ data, originalDoc, operation, req }) => {
      if (operation === 'update' && originalDoc && data.kycLevel !== undefined && data.kycLevel !== originalDoc.kycLevel) {
        data.kycReviewedBy = req.user?.collection === 'admins' ? req.user.id : null
        data.kycReviewedAt = new Date().toISOString()
      }
      return data
    }],
    afterChange: [async ({ doc, previousDoc, operation, req }) => {
      // Screen new customers and any change of name against the sanctions list.
      if (operation === 'create' || doc.name !== previousDoc?.name) await screenCustomer(req.payload, req, doc.id)
      if (operation === 'update' && previousDoc && doc.kycLevel !== previousDoc.kycLevel) {
        await logCompliance(req.payload, req, { kind: 'kyc-level', user: doc.id, staff: req.user?.collection === 'admins' ? req.user.id : null, detail: `KYC level ${previousDoc.kycLevel ?? 'unset'} -> ${doc.kycLevel}` })
      }
    }],
  },
  fields: [
    { name: 'kycLevel', type: 'select', defaultValue: 'standard', options: kycLevels.map(v => ({ label: v[0].toUpperCase() + v.slice(1), value: v })), access: { create: noField, update: hasRoleField('compliance') }, admin: { position: 'sidebar', description: 'Verification level: sets the customer\'s per-payment and daily outflow limits. Compliance only.' } },
    { name: 'kycReviewedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'kycReviewedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'name', type: 'text', required: true, maxLength: 100 },
    // Set only by the OTP flow on the server. Nobody can edit these by hand.
    { name: 'emailVerifiedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'phoneVerifiedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'verifiedPhone', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true } },
    // Contact details and alert preferences. Changed only through the profile routes, which re-check identity.
    { name: 'contactAddress', type: 'text', maxLength: 200, access: { create: noField, update: noField } },
    { name: 'contactCity', type: 'text', maxLength: 100, access: { create: noField, update: noField } },
    { name: 'contactProvince', type: 'text', maxLength: 100, access: { create: noField, update: noField } },
    { name: 'emailAlerts', type: 'checkbox', defaultValue: true, access: { create: noField, update: noField } },
    { name: 'marketingConsent', type: 'checkbox', defaultValue: false, access: { create: noField, update: noField } },
    // App lock (PIN and passkeys). Written only by the server. The PIN is stored as a salted scrypt hash, never in clear.
    { name: 'appPinHash', type: 'text', access: { create: noField, update: noField, read: noField }, admin: { hidden: true } },
    { name: 'appPinFails', type: 'number', defaultValue: 0, access: { create: noField, update: noField, read: noField }, admin: { hidden: true } },
    { name: 'passkeys', type: 'json', access: { create: noField, update: noField, read: noField }, admin: { hidden: true } },
    { name: 'pushEnabled', type: 'checkbox', defaultValue: false, access: { create: noField, update: noField }, admin: { hidden: true } },
    { name: 'lowBalanceThreshold', type: 'number', defaultValue: 10000, access: { create: noField, update: noField }, admin: { description: 'Ngwee. Customer is alerted when a balance falls below this.' } },
  ],
}
