import type { CollectionConfig } from 'payload'
import { noField, isStaff, hasRole, superAdminOnly } from './banking-access'
import { APIError } from 'payload'
import { kycLevels, screenCustomer } from '../lib/compliance'

export const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email', group: 'Banking applications' },
  auth: {
    tokenExpiration: 60 * 60 * 2, maxLoginAttempts: 5, lockTime: 10 * 60 * 1000,
  },
  access: {
    admin: () => false,
    create: ({ req }) => hasRole('operations')({ req } as never) === true || req.context.publicSignup === true,
    read: ({ req }) => hasRole('operations', 'compliance', 'support', 'teller', 'branch-admin', 'risk', 'audit')({ req } as never) === true ? true : req.user?.collection === 'users' ? { id: { equals: req.user.id } } : false,
    update: ({ req }) => hasRole('operations', 'compliance')({ req } as never) === true ? true : isStaff(req) ? false : req.user?.collection === 'users' && req.context.accountMutation === true ? { id: { equals: req.user.id } } : false,
    delete: superAdminOnly,
  },
  hooks: {
    beforeChange: [async ({ data, originalDoc, operation, req }) => {
      // KYC levels change only through setKycLevel (src/lib/staff-decisions.ts), which commits the level with its
      // audit event. Any other save keeps the level currently stored, read fresh, so an edit made from a stale screen
      // cannot restore an old level.
      if (operation !== 'update' || !originalDoc || req.context?.staffDecision === true) return data
      if (data.kycLevel !== undefined && data.kycLevel !== originalDoc.kycLevel) throw new APIError('Change the KYC level on the staff queue (/staff/queue).', 403)
      const fresh = await req.payload.findByID({ collection: 'users', id: originalDoc.id, req, depth: 0, overrideAccess: true, select: { kycLevel: true, kycReviewedBy: true, kycReviewedAt: true } })
      data.kycLevel = fresh.kycLevel; data.kycReviewedBy = fresh.kycReviewedBy; data.kycReviewedAt = fresh.kycReviewedAt
      return data
    }],
    afterChange: [async ({ doc, previousDoc, operation, req }) => {
      // Screen new customers and any change of name. Best effort: the outflow check screens the customer again live,
      // so a screening that fails here can never leave a listed customer able to move money out.
      if (operation === 'create' || doc.name !== previousDoc?.name) {
        try { await screenCustomer(req.payload, req, doc.id) } catch (error) { console.error('[screening] customer screening failed:', error instanceof Error ? error.message : error) }
      }
    }],
  },
  fields: [
    { name: 'jurisdiction', type: 'select', defaultValue: 'ZM', index: true, options: [{ label: 'Zambia', value: 'ZM' }, { label: 'South Africa', value: 'ZA' }], access: { create: noField, update: noField }, admin: { position: 'sidebar', description: 'The country whose rules apply to this customer (KYC, limits, reporting, which currencies they may hold). Set at onboarding.' } },
    { name: 'kycLevel', type: 'select', defaultValue: 'standard', options: kycLevels.map(v => ({ label: v[0].toUpperCase() + v.slice(1), value: v })), access: { create: noField, update: noField }, admin: { position: 'sidebar', description: 'Verification level: sets the customer\'s per-payment and daily outflow limits. Changed by compliance on the staff queue.' } },
    { name: 'riskRating', type: 'select', index: true, options: ['low', 'medium', 'high'], access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'From onboarding; changed only by a periodic KYC review.' } },
    { name: 'kycReviewDue', type: 'date', index: true, access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'Next periodic KYC review (high risk yearly, medium every 2 years, low every 3 years).' } },
    { name: 'kycReviewedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'kycReviewedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'name', type: 'text', required: true, maxLength: 100 },
    // Set only by the OTP flow on the server. Nobody can edit these by hand.
    { name: 'emailVerifiedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'phoneVerifiedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'verifiedPhone', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'contactChangedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Last change of email or mobile number. Fraud scoring treats payments in the following 3 days as riskier.' } },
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
