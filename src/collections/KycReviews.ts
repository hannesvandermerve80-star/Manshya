import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, roleOf } from './banking-access'
import { nextReviewDue } from '../lib/kyc'

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))

/**
 * Periodic KYC reviews. Compliance reviews each customer when their review falls due (high risk yearly, medium every
 * two years, low every three), records what was checked and the outcome, and may change the risk rating. The next due
 * date follows from the rating. Reviews are never edited or deleted. Restricting or exiting a customer is done with an
 * account restriction or closure, recorded here as the outcome.
 */
export const KycReviews: CollectionConfig = {
  slug: 'kyc-reviews',
  labels: { singular: 'KYC review', plural: 'KYC reviews' },
  admin: { group: 'Compliance', useAsTitle: 'id', defaultColumns: ['customer', 'outcome', 'newRating', 'nextDue', 'createdAt'], description: 'Periodic customer due diligence reviews. See /staff/reports/kyc-reviews for customers due.' },
  access: {
    create: ({ req }) => req.user?.collection === 'admins' && ['super-admin', 'compliance'].includes(roleOf(req) ?? ''),
    read: hasRole('compliance', 'audit'),
    update: () => false,
    delete: () => false,
  },
  hooks: {
    beforeChange: [async ({ data, operation, req }) => {
      if (operation !== 'create') throw new APIError('Reviews are not changed after they are recorded.', 409)
      if (!req.user || req.user.collection !== 'admins') throw new APIError('Only compliance records KYC reviews.', 403)
      const customer = await req.payload.findByID({ collection: 'users', id: idOf(data.customer), req, depth: 0, overrideAccess: true }).catch(() => { throw new APIError('Choose the customer.', 400) })
      const notes = String(data.notes ?? '').trim()
      if (notes.length < 20 || notes.length > 2000) throw new APIError('Record what was checked (identity still valid, address, activity against the profile, screening), at least 20 characters.', 400)
      if (!['no-change', 'rating-changed', 'restricted', 'exit'].includes(String(data.outcome))) throw new APIError('Choose the outcome.', 400)
      const previousRating = customer.riskRating ?? 'low'
      const newRating = ['low', 'medium', 'high'].includes(String(data.newRating)) ? String(data.newRating) : previousRating
      if (data.outcome === 'rating-changed' && newRating === previousRating) throw new APIError('Choose the new risk rating.', 400)
      return { customer: customer.id, outcome: data.outcome, notes, previousRating, newRating, nextDue: nextReviewDue(newRating), reviewedBy: req.user.id }
    }],
    afterChange: [async ({ doc, req, operation }) => {
      if (operation !== 'create') return
      await req.payload.update({ collection: 'users', id: idOf(doc.customer), req, depth: 0, overrideAccess: true, data: { riskRating: doc.newRating, kycReviewDue: doc.nextDue, kycReviewedBy: idOf(doc.reviewedBy) as number, kycReviewedAt: new Date().toISOString() } })
    }],
  },
  fields: [
    { name: 'customer', type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'outcome', type: 'select', required: true, options: [{ label: 'No change', value: 'no-change' }, { label: 'Risk rating changed', value: 'rating-changed' }, { label: 'Account restricted', value: 'restricted' }, { label: 'Relationship to be exited', value: 'exit' }] },
    { name: 'newRating', type: 'select', options: ['low', 'medium', 'high'], admin: { description: 'Leave as is to keep the current rating.' } },
    { name: 'notes', type: 'textarea', required: true, maxLength: 2000, admin: { description: 'What was checked: identity still valid, address, activity against the profile, screening, source of funds.' } },
    { name: 'previousRating', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'nextDue', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'reviewedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
