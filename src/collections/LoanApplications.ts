import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, ownerOrStaff, staffField } from './banking-access'
import { addNotification, emailAlert, ownerId } from '../lib/alerts'

/**
 * A customer's loan application. Created only by the signed-in customer through the server route.
 * Staff review it and record a decision; this does not move money. Any loan is disbursed and repaid
 * under a signed loan agreement handled by staff outside the ledger.
 */
export const LoanApplications: CollectionConfig = {
  slug: 'loan-applications',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'owner', 'amountKwacha', 'termMonths', 'status', 'createdAt'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations', 'compliance'), delete: () => false },
  hooks: {
    beforeChange: [({ data, originalDoc, req }) => {
      if (!originalDoc || data.status === undefined || data.status === originalDoc.status) return data
      if (['approved', 'declined'].includes(originalDoc.status)) throw new APIError('This application has already been decided.', 409)
      if (['approved', 'declined'].includes(data.status)) {
        if (!String(data.staffNote ?? originalDoc.staffNote ?? '').trim()) throw new APIError('Add a note for the customer explaining the decision, including next steps.', 400)
        data.decidedBy = req.user?.id; data.decidedAt = new Date().toISOString()
      }
      return data
    }],
    afterChange: [async ({ doc, previousDoc, req }) => {
      if (!previousDoc || doc.status === previousDoc.status || !['approved', 'declined'].includes(doc.status)) return
      const title = doc.status === 'approved' ? 'Your loan application was approved' : 'Your loan application was not approved'
      const body = `Application ${doc.reference}. ${doc.staffNote ?? ''}`.trim()
      await addNotification(req.payload, req, ownerId(doc.owner), title, body, 'account')
      void emailAlert(req.payload, ownerId(doc.owner), title, body)
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, access: { update: noField } },
    { name: 'amount', type: 'number', required: true, access: { update: noField }, admin: { description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'termMonths', type: 'number', required: true, min: 3, max: 60, access: { update: noField } },
    { name: 'purpose', type: 'select', required: true, options: ['business', 'education', 'home', 'vehicle', 'emergency', 'other'], access: { update: noField } },
    { name: 'employment', type: 'text', required: true, maxLength: 120, access: { update: noField }, admin: { description: 'Employer or business, and role.' } },
    { name: 'monthlyIncome', type: 'number', required: true, access: { update: noField }, admin: { description: 'Ngwee per month, as stated by the customer. Verify with documents.' } },
    { name: 'details', type: 'textarea', maxLength: 1000, access: { update: noField } },
    { name: 'status', type: 'select', defaultValue: 'submitted', options: ['submitted', 'in-review', 'approved', 'declined'], index: true, access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'staffNote', type: 'textarea', maxLength: 500, access: { create: noField, update: staffField }, admin: { description: 'Visible to the customer. Required when approving or declining.' } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
