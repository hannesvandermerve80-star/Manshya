import { APIError, type CollectionConfig } from 'payload'
import { sql } from '@payloadcms/db-sqlite'
import { getCardProcessor } from '../lib/card-processor'
import { hasRole, noField, ownerOrStaff } from './banking-access'

/**
 * Debit card lifecycle: requested -> issued (staff add the last 4 digits and expiry) -> active (customer activates)
 * -> blocked / lost / cancelled. Full card numbers and PINs are never stored here; they belong to the card issuer.
 */
export const Cards: CollectionConfig = {
  slug: 'cards',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'owner', 'status', 'last4', 'expiry'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, originalDoc, req }) => {
      // Every check that can reject this save runs before the token is claimed, so a rejected save leaves no token behind.
      if (data.last4 !== undefined && data.last4 !== null && data.last4 !== '' && !/^\d{4}$/.test(String(data.last4))) throw new APIError('Enter the last 4 digits of the card.', 400)
      if (data.expiry !== undefined && data.expiry !== null && data.expiry !== '' && !/^(0[1-9]|1[0-2])\/\d{2}$/.test(String(data.expiry))) throw new APIError('Enter the expiry as MM/YY.', 400)
      if (operation === 'update' && originalDoc && req.user?.collection === 'admins') {
        if (data.status === 'issued' && getCardProcessor() && !(data.processorRef ?? originalDoc.processorRef)) throw new APIError('Enter the card processor reference before marking the card as issued.', 400)
        if (data.status === 'issued' && !((data.last4 ?? originalDoc.last4) && (data.expiry ?? originalDoc.expiry))) throw new APIError('Enter the last 4 digits and the expiry (MM/YY) before marking the card as issued.', 400)
        if (data.status && !['issued', 'cancelled', 'blocked'].includes(data.status) && data.status !== originalDoc.status) throw new APIError('Staff can set issued, blocked or cancelled. Customers activate their own card.', 400)
      }
      // The processor token is what card payments are authorised against: once set it can never move to another card
      // (or be changed), and no two cards may share it. Applies to every writer, staff or code.
      if (data.processorRef !== undefined) {
        const next = typeof data.processorRef === 'string' && data.processorRef.trim() ? data.processorRef.trim() : null
        if (next && next.length > 80) throw new APIError('The card processor reference is too long.', 400)
        data.processorRef = next
        const updating = operation === 'update' && originalDoc?.id !== undefined
        const was = updating ? (originalDoc?.processorRef ?? null) : null
        if (was && next !== was) throw new APIError('The card processor reference cannot be changed once set. Cancel this card and issue a new one.', 400)
        // Saving "no token" never writes: it must not clear a token another save has just claimed.
        if (!next) delete data.processorRef
        if (!was && next) {
          const taken = await req.payload.count({ collection: 'cards', req, overrideAccess: true, where: { and: [{ processorRef: { equals: next } }, ...(updating ? [{ id: { not_equals: originalDoc!.id } }] : [])] } })
          if (taken.totalDocs) throw new APIError('Another card already has this processor reference.', 409)
          // First assignment on an existing card: claim it atomically, so a concurrent save based on the same stale
          // read cannot replace it (the unique index stops two cards sharing one token).
          if (updating) {
            const db = req.payload.db as unknown as { drizzle: { run: (q: unknown) => Promise<{ rowsAffected?: number }> } }
            try {
              const res = await db.drizzle.run(sql`UPDATE cards SET processor_ref = ${next} WHERE id = ${originalDoc!.id} AND (processor_ref IS NULL OR processor_ref = '')`)
              if (!res.rowsAffected) throw new APIError('This card was given a processor reference meanwhile. Reload it.', 409)
            } catch (error) {
              if (error instanceof APIError) throw error
              throw new APIError('Another card already has this processor reference.', 409)
            }
          }
        }
      }
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, access: { create: noField, update: noField } },
    { name: 'status', type: 'select', defaultValue: 'requested', options: ['requested', 'issued', 'active', 'blocked', 'lost', 'cancelled'], admin: { position: 'sidebar' } },
    { name: 'network', type: 'select', defaultValue: 'visa', options: [{ label: 'Visa', value: 'visa' }, { label: 'Mastercard', value: 'mastercard' }], access: { create: noField, update: noField }, admin: { position: 'sidebar', description: 'Chosen by the customer when they requested the card.' } },
    { name: 'processorRef', type: 'text', maxLength: 80, unique: true, index: true, admin: { description: 'The card processor\'s reference for this card. Never enter a full card number, CVV or PIN.' } },
    { name: 'last4', type: 'text', minLength: 4, maxLength: 4, admin: { description: 'Last 4 digits of the issued card.' } },
    { name: 'expiry', type: 'text', maxLength: 5, admin: { description: 'MM/YY' } },
    { name: 'onlineEnabled', type: 'checkbox', defaultValue: true, access: { create: noField, update: noField } },
    { name: 'internationalEnabled', type: 'checkbox', defaultValue: false, access: { create: noField, update: noField } },
    { name: 'contactlessEnabled', type: 'checkbox', defaultValue: true, access: { create: noField, update: noField } },
    { name: 'dailyLimit', type: 'number', min: 1, access: { create: noField, update: noField }, admin: { description: 'Daily card spending limit the customer set, in ngwee. Empty means no card limit beyond the account limits. Applied by the card partner once the card programme is live.' } },
    { name: 'deliveryNote', type: 'text', maxLength: 200, admin: { description: 'Where and when the card will be collected or delivered. Visible to the customer.' } },
  ],
}
