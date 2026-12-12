import type { CollectionConfig } from 'payload'
import { hasRoleField, noField } from './banking-access'
import { APIError } from 'payload'
import { kycLevels, logCompliance, screenCustomer } from '../lib/compliance'
import { conditionalUpdate } from '../lib/gl'
import { inLedgerTransaction } from '../lib/ledger'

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
    beforeChange: [async ({ data, originalDoc, operation, req }) => {
      if (operation === 'update' && originalDoc && data.kycLevel !== undefined && data.kycLevel !== originalDoc.kycLevel) {
        if (!(kycLevels as readonly string[]).includes(String(data.kycLevel))) throw new APIError('Choose a KYC level.', 400)
        data.kycReviewedBy = req.user?.collection === 'admins' ? req.user.id : null
        data.kycReviewedAt = new Date().toISOString()
        // The new level and its audit event commit together, claimed against the level that was read: a change is
        // never in force without its log entry, and two changes from the same stale read cannot both apply.
        await inLedgerTransaction(req.payload, undefined, async tx => {
          if (!(await conditionalUpdate(req.payload, tx, 'users', originalDoc.id, ['kyc_level', originalDoc.kycLevel ?? null], { kyc_level: data.kycLevel, kyc_reviewed_by_id: data.kycReviewedBy ?? null, kyc_reviewed_at: data.kycReviewedAt }))) throw new APIError('This customer\'s KYC level was changed meanwhile. Reload it.', 409)
          await logCompliance(req.payload, tx, { kind: 'kyc-level', user: originalDoc.id, staff: data.kycReviewedBy, detail: `KYC level ${originalDoc.kycLevel ?? 'unset'} -> ${data.kycLevel}` })
        })
      }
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
