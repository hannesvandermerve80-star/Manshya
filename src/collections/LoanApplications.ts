import { currencyOf } from '../lib/currency'
import { APIError, type CollectionConfig } from 'payload'
import { hasRoleField, noField, staffField, ownerOrRoles, CUSTOMER_SERVICE } from './banking-access'

/**
 * A customer's loan application. Created only by the signed-in customer through the server route.
 * Staff review it and record a decision. An approved loan is paid out in a second step by a different staff member,
 * with a rate and a confirmed signed agreement; that posts the credit. Repayments come from the customer's account
 * through the server and reduce `outstanding`. Money only ever moves through the ledger.
 */
export const LoanApplications: CollectionConfig = {
  slug: 'loan-applications',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'owner', 'amount', 'termMonths', 'status', 'createdAt'] },
  // Loan decisions and payouts are made on the staff queue (src/lib/staff-money.ts), each in one ledger transaction.
  // Repayments update the loan from the ledger (context loanRepayment). No other path can change its status.
  access: { create: () => false, read: ownerOrRoles(...CUSTOMER_SERVICE), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, originalDoc, context, req }) => {
      // Loans are kwacha only in this release: never paid into a rand account.
      if (operation === 'create' && data.account !== undefined && data.account !== null) {
        const accountId = typeof data.account === 'object' ? (data.account as { id: number }).id : data.account
        const account = await req.payload.findByID({ collection: 'accounts', id: accountId, req, depth: 0, overrideAccess: true, select: { currency: true } })
        if (currencyOf(account.currency) !== 'ZMW') throw new APIError('Loans are available for kwacha accounts only.', 409)
      }
      if (context?.loanRepayment || context?.staffDecision === true || operation !== 'update') return data
      const moved = ['status', 'outstanding', 'totalRepayable', 'monthlyInstalment', 'interestRatePct', 'disbursedBy', 'disbursedAt', 'disbursementTransaction', 'decidedBy', 'decidedAt', 'agreementSigned']
        .some(f => data[f] !== undefined && String(data[f]) !== String(originalDoc?.[f] ?? ''))
      if (moved) throw new APIError('Decide loans on the staff queue (/staff/queue).', 403)
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, access: { update: noField } },
    { name: 'amount', label: 'Amount', type: 'number', required: true, access: { update: noField }, admin: { components: { Cell: '/components/admin/KwachaCell#KwachaCell' }, description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'termMonths', type: 'number', required: true, min: 3, max: 60, access: { update: noField } },
    { name: 'purpose', type: 'select', required: true, options: ['business', 'education', 'home', 'vehicle', 'emergency', 'other'], access: { update: noField } },
    { name: 'employment', type: 'text', required: true, maxLength: 120, access: { update: noField }, admin: { description: 'Employer or business, and role.' } },
    { name: 'monthlyIncome', type: 'number', required: true, access: { update: noField }, admin: { description: 'Ngwee per month, as stated by the customer. Verify with documents.' } },
    { name: 'details', type: 'textarea', maxLength: 1000, access: { update: noField } },
    { name: 'status', type: 'select', defaultValue: 'submitted', options: [{ label: 'Submitted', value: 'submitted' }, { label: 'In review', value: 'in-review' }, { label: 'Approved, waiting for a second person to pay out', value: 'approved' }, 'declined', 'disbursed', 'repaid'], index: true, access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'staffNote', type: 'textarea', maxLength: 500, access: { create: noField, update: staffField }, admin: { description: 'Visible to the customer. Required when approving or declining.' } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'interestRatePct', type: 'number', min: 0, max: 60, access: { create: noField, update: hasRoleField('operations') }, admin: { position: 'sidebar', description: 'Yearly rate in the signed agreement. Set when paying out.' } },
    { name: 'agreementSigned', type: 'checkbox', defaultValue: false, access: { create: noField, update: hasRoleField('operations') }, admin: { position: 'sidebar', description: 'Tick when the signed loan agreement is on file. Required to pay out.' } },
    { name: 'monthlyInstalment', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Ngwee. Worked out when paid out.' } },
    { name: 'totalRepayable', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Ngwee. Principal plus interest.' } },
    { name: 'outstanding', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Ngwee still to repay.' } },
    { name: 'disbursedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'disbursedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'disbursementTransaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
