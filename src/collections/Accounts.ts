import { APIError, type CollectionConfig } from 'payload'
import type { FieldAccess } from 'payload'
import { hasRole, hasRoleField, noField, ownerOrStaff } from './banking-access'

/** Directors' ID numbers and phones: the owning customer (the collection already limits them to their own accounts) and the staff who approve accounts. */
const directorsRead: FieldAccess = args => args.req.user?.collection === 'users' || hasRoleField('operations', 'compliance')(args)
import { formatMoney } from '../lib/money'
import { addNotification } from '../lib/alerts'

export const MAX_ACCOUNTS = 3

export const accountStatuses = ['pending-approval', 'approved', 'active', 'frozen', 'closed', 'declined'] as const

/**
 * A customer's bank account. The number is generated when the application is submitted.
 * Status flow: pending-approval -> approved (staff) -> active (first confirmed deposit).
 * Balances change only through the ledger (src/lib/ledger.ts), never by editing here.
 */
export const Accounts: CollectionConfig = {
  slug: 'accounts',
  admin: { group: 'Banking operations', useAsTitle: 'accountNumber', defaultColumns: ['accountNumber', 'owner', 'type', 'status', 'balanceDisplay'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations', 'compliance'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, originalDoc, req, operation }) => {
      if (operation === 'create') {
        // A customer can hold at most three accounts: one Everyday, one Savings plan and one Business account.
        const owner = typeof data.owner === 'object' ? (data.owner as { id: number }).id : data.owner
        if (owner) {
          const held = await req.payload.find({ collection: 'accounts', req, overrideAccess: true, depth: 0, limit: 10, pagination: false, where: { and: [{ owner: { equals: owner } }, { status: { not_in: ['closed', 'declined'] } }] } })
          const type = (data.type as string) ?? 'Everyday'
          if (held.docs.some(a => a.type === type)) throw new APIError(`You already have ${type === 'Savings' ? 'a Savings plan' : `an ${type} account`}. Each customer can have one of each type.`, 409)
          if (held.totalDocs >= MAX_ACCOUNTS) throw new APIError('You already have three accounts: Everyday, Savings plan and Business. That is the most we offer.', 409)
        }
        return data
      }
      if (data.status === undefined || data.status === originalDoc.status || req.context.ledger === true) return data
      const to = data.status as string, from = originalDoc.status as string
      if (to === 'active' && !originalDoc.activatedAt) throw new APIError('An account becomes active when its first deposit is confirmed. Record the deposit under Deposits.', 400)
      if (to === 'closed' && (originalDoc.balance ?? 0) !== 0) throw new APIError(`Only an empty account can be closed. The balance is ${formatMoney(originalDoc.balance ?? 0)}.`, 400)
      if (from === 'declined' || from === 'closed') throw new APIError('A declined or closed account cannot be changed.', 400)
      return data
    }],
    afterChange: [async ({ doc, previousDoc, req }) => {
      if (!doc.openedInApp || !previousDoc || previousDoc.status !== 'pending-approval' || doc.status === previousDoc.status) return
      const owner = typeof doc.owner === 'object' ? doc.owner.id : doc.owner
      const label = doc.type === 'Savings' ? 'Savings plan' : `${doc.type} account`
      if (doc.status === 'approved') await addNotification(req.payload, req, owner, `${label} approved`, `Your ${label.toLowerCase()} ${doc.accountNumber} is approved. Make your first deposit to activate it.`, 'account')
      if (doc.status === 'declined') await addNotification(req.payload, req, owner, `${label} not approved`, `We could not open your ${label.toLowerCase()}. Call +260 955 548 500 for details.`, 'account')
    }],
  },
  fields: [
    { name: 'accountNumber', type: 'text', unique: true, index: true, required: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'application', type: 'relationship', relationTo: 'applications', index: true, access: { create: noField, update: noField } },
    { name: 'type', type: 'select', options: ['Everyday', 'Savings', 'Business'], defaultValue: 'Everyday', access: { update: noField } },
    { name: 'openedInApp', type: 'checkbox', defaultValue: false, access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'Requested from inside the app after the first account. Check the customer’s details before approving.' } },
    { name: 'businessName', type: 'text', maxLength: 120, access: { create: noField, update: noField }, admin: { readOnly: true, condition: data => data?.type === 'Business' } },
    { name: 'registrationNumber', type: 'text', maxLength: 30, access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Company registration number given by the customer. Check it against the registry before approving.', condition: data => data?.type === 'Business' } },
    { name: 'directors', type: 'array', maxRows: 9, access: { create: noField, update: noField, read: directorsRead }, admin: { readOnly: true, description: 'Other directors given by the customer when requesting a Business account (the customer is the first director). Check each against the company register and their ID before approving.', condition: data => data?.type === 'Business' },
      fields: [
        { name: 'fullName', type: 'text', required: true, maxLength: 100 },
        { name: 'idNumber', type: 'text', required: true, maxLength: 30, admin: { description: 'NRC or passport number.' } },
        { name: 'phone', type: 'text', maxLength: 20 },
      ] },
    { name: 'nickname', type: 'text', maxLength: 60, access: { create: noField } },
    { name: 'lockedUntil', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Set by the customer (fixed deposit). Money cannot leave this account before this date. It can be extended but never shortened.' } },
    { name: 'savingsTarget', type: 'number', min: 0, access: { create: noField }, admin: { description: 'Ngwee. Optional savings goal.' } },
    { name: 'targetDate', type: 'date', access: { create: noField } },
    { name: 'currency', type: 'text', defaultValue: 'ZMW', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'status', type: 'select', defaultValue: 'pending-approval', options: [...accountStatuses], index: true, admin: { position: 'sidebar', description: 'Approving the application sets this to approved. The first confirmed deposit makes it active.' } },
    { name: 'balance', type: 'number', defaultValue: 0, access: { create: noField, update: noField }, admin: { readOnly: true, description: 'In ngwee (100 ngwee = K1). Changed only by ledger postings.' } },
    { name: 'balanceDisplay', type: 'text', virtual: true, access: { create: noField, update: noField }, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => formatMoney(Number(siblingData?.balance ?? 0))] } },
    { name: 'commitmentAcceptedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'When the customer accepted that the founding commitment fee is non-refundable and that they cannot transact before we are licensed.' } },
    { name: 'commitmentTermsVersion', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'commitmentPaidAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Set when staff record the founding commitment fee under Commitment fees.' } },
    { name: 'activatedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
