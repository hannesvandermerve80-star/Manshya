import { APIError, type CollectionConfig } from 'payload'
import { hasRole, hasRoleField, noField, ownerOrStaff, roleOf, staffField } from './banking-access'
import { postLoanDisbursement, payoutRecovery } from '../lib/ledger'
import { addNotification, emailAlert, ownerId } from '../lib/alerts'

/**
 * A customer's loan application. Created only by the signed-in customer through the server route.
 * Staff review it and record a decision. An approved loan is paid out in a second step by a different staff member,
 * with a rate and a confirmed signed agreement; that posts the credit. Repayments come from the customer's account
 * through the server and reduce `outstanding`. Money only ever moves through the ledger.
 */
export const LoanApplications: CollectionConfig = {
  slug: 'loan-applications',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'owner', 'amount', 'termMonths', 'status', 'createdAt'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations', 'compliance'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, originalDoc, req, context }) => {
      if (context?.loanRepayment) return data
      if (!originalDoc || data.status === undefined || data.status === originalDoc.status) return data
      if (['declined', 'disbursed', 'repaid'].includes(originalDoc.status)) throw new APIError('This application is closed.', 409)
      if (originalDoc.status === 'approved' && data.status === 'declined') {
        // An approved loan can be declined only after its payout was reversed: a new decision, with a note.
        // Only a verified, full recovery of this loan's own payout, on the same account, allows a new decision.
        const recovery = await payoutRecovery(req.payload, req, `LOAN-${originalDoc.reference}`)
        if (!recovery.payout || !recovery.full) throw new APIError(recovery.payout ? `This loan's payout is not fully reversed (${(recovery.recovered / 100).toFixed(2)} of ${(recovery.payout.amount / 100).toFixed(2)} recovered). Reverse the rest first.` : 'This application has already been decided. Approved loans can only be paid out, unless the payout was reversed.', 409)
        if (!String(data.staffNote ?? '').trim() || String(data.staffNote).trim() === String(originalDoc.staffNote ?? '').trim()) throw new APIError('Add a new note explaining why the loan is declined after its payout was reversed.', 400)
        data.decidedBy = req.user?.id; data.decidedAt = new Date().toISOString()
        return data
      }
      if (originalDoc.status === 'approved' && data.status !== 'disbursed') throw new APIError('This application has already been decided. Approved loans can only be paid out.', 409)
      if (['approved', 'declined'].includes(data.status)) {
        if (!String(data.staffNote ?? originalDoc.staffNote ?? '').trim()) throw new APIError('Add a note for the customer explaining the decision, including next steps.', 400)
        data.decidedBy = req.user?.id; data.decidedAt = new Date().toISOString()
      }
      if (data.status === 'disbursed') {
        if (originalDoc.status !== 'approved') throw new APIError('Approve the application first. A different staff member then pays it out.', 409)
        const role = roleOf(req)
        if (role !== 'super-admin' && role !== 'operations') throw new APIError('Only operations staff can pay out a loan.', 403)
        const decider = typeof originalDoc.decidedBy === 'object' ? originalDoc.decidedBy?.id : originalDoc.decidedBy
        if (!req.user || !decider || String(decider) === String(req.user.id)) throw new APIError('A different staff member must pay out this loan. You approved it, so you cannot also pay it out.', 403)
        const rawRate = data.interestRatePct ?? originalDoc.interestRatePct
        const rate = rawRate === null || rawRate === undefined || rawRate === '' ? NaN : Number(rawRate)
        if (!Number.isFinite(rate) || rate < 0 || rate > 60) throw new APIError('Enter the yearly interest rate (0 to 60) before paying out.', 400)
        if (!(data.agreementSigned ?? originalDoc.agreementSigned)) throw new APIError('Confirm the signed loan agreement is on file before paying out.', 400)
        const principal = Number(originalDoc.amount), n = Number(originalDoc.termMonths), r = rate / 100 / 12
        const instalment = Math.ceil(r === 0 ? principal / n : (principal * r) / (1 - (1 + r) ** -n))
        const accountId = typeof originalDoc.account === 'object' ? originalDoc.account.id : originalDoc.account
        // The loan is saved as disbursed inside the payout's own database transaction; the fields below repeat it here.
        const entry = await postLoanDisbursement(req.payload, req, { accountId, amount: principal, loanReference: originalDoc.reference, totalRepayable: instalment * n, loan: { id: originalDoc.id, interestRatePct: rate, monthlyInstalment: instalment, disbursedBy: req.user.id } })
        // Save exactly what the payout transaction stored (fresh from the database), so this save can never overwrite
        // a repayment recorded after the payout committed.
        const fresh = await req.payload.findByID({ collection: 'loan-applications', id: originalDoc.id, depth: 0, overrideAccess: true })
        Object.assign(data, { status: fresh.status, interestRatePct: fresh.interestRatePct, monthlyInstalment: fresh.monthlyInstalment, totalRepayable: fresh.totalRepayable, outstanding: fresh.outstanding, disbursedBy: fresh.disbursedBy, disbursedAt: fresh.disbursedAt, disbursementTransaction: fresh.disbursementTransaction ?? entry.id })
      }
      return data
    }],
    afterChange: [async ({ doc, previousDoc, req, context }) => {
      if (context?.loanRepayment || !previousDoc || doc.status === previousDoc.status || !['approved', 'declined', 'disbursed'].includes(doc.status)) return
      const title = doc.status === 'approved' ? 'Your loan application was approved' : doc.status === 'declined' ? 'Your loan application was not approved' : 'Your loan has been paid into your account'
      const body = doc.status === 'disbursed'
        ? `Loan ${doc.reference}: ${doc.interestRatePct}% a year, K${(doc.monthlyInstalment / 100).toFixed(2)} a month over ${doc.termMonths} months, K${(doc.totalRepayable / 100).toFixed(2)} in total. Repay from the Loans page.`
        : `Application ${doc.reference}. ${doc.staffNote ?? ''}`.trim()
      await addNotification(req.payload, req, ownerId(doc.owner), title, body, 'account')
      void emailAlert(req.payload, ownerId(doc.owner), title, body)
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
