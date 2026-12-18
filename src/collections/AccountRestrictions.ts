import { randomBytes } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, roleOf } from './banking-access'
import { restrictionKinds } from '../lib/restrictions'
import { addNotification } from '../lib/alerts'

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))
const mayDecide = (req: Parameters<typeof roleOf>[0]) => ['super-admin', 'compliance', 'operations'].includes(roleOf(req) ?? '')
const text = (v: unknown) => String(v ?? '').trim()

/**
 * Holds on an account (no debits, no credits, or no movement), under maker-checker:
 * proposed (by one staff member) -> active (approved by another) or rejected;
 * active -> lift-proposed (a staff member asks to lift it, with a reason) -> lifted (approved by someone else than
 * the one who asked) or back to active (the lift is turned down).
 * A restriction is in force from approval until the lift is approved. Nothing is edited or deleted: every step is
 * recorded with who did it and when.
 */
export const AccountRestrictions: CollectionConfig = {
  slug: 'account-restrictions',
  labels: { singular: 'Account restriction', plural: 'Account restrictions' },
  admin: { group: 'Compliance', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'kind', 'status', 'createdAt'], description: 'Hold an account (court order, fraud, investigation). A second staff member approves each restriction and each lift.' },
  access: {
    create: ({ req }) => mayDecide(req),
    read: hasRole('compliance', 'operations', 'audit'),
    update: ({ req }) => mayDecide(req),
    delete: () => false,
  },
  hooks: {
    beforeChange: [async ({ data, operation, originalDoc, req }) => {
      if (!req.user || req.user.collection !== 'admins') throw new APIError('Only staff can restrict accounts.', 403)
      const me = String(req.user.id)
      if (operation === 'create') {
        if (!(restrictionKinds as readonly string[]).includes(String(data.kind))) throw new APIError('Choose no debits, no credits or no movement.', 400)
        const reason = text(data.reason)
        if (reason.length < 10 || reason.length > 500) throw new APIError('Give the reason (10 to 500 characters).', 400)
        const account = await req.payload.findByID({ collection: 'accounts', id: idOf(data.account), req, depth: 0, overrideAccess: true }).catch(() => { throw new APIError('Choose the account.', 400) })
        return { account: account.id, kind: data.kind, reason, legalReference: text(data.legalReference).slice(0, 80) || undefined, reference: `RST-${randomBytes(5).toString('hex').toUpperCase()}`, status: 'proposed', requestedBy: req.user.id }
      }
      if (!originalDoc) throw new APIError('Restriction not found.', 404)
      const kept = Object.fromEntries(['reference', 'account', 'kind', 'reason', 'legalReference', 'requestedBy', 'approvedBy', 'approvedAt', 'liftReason', 'liftRequestedBy', 'liftRequestedAt', 'decisionNote'].map(k => [k, originalDoc[k]]))
      const from = originalDoc.status, to = data.status
      const note = text(data.decisionNote).slice(0, 300)
      if (from === 'proposed' && (to === 'active' || to === 'rejected')) {
        if (String(idOf(originalDoc.requestedBy)) === me) throw new APIError('A different staff member must approve this. You cannot approve your own request.', 403)
        if (to === 'rejected' && note.length < 5) throw new APIError('Say why you are rejecting this restriction.', 400)
        return { ...kept, status: to, approvedBy: req.user.id, approvedAt: new Date().toISOString(), decisionNote: note || undefined }
      }
      if (from === 'active' && to === 'lift-proposed') {
        const liftReason = text(data.liftReason)
        if (liftReason.length < 10 || liftReason.length > 500) throw new APIError('Give the reason for lifting it (10 to 500 characters).', 400)
        return { ...kept, status: to, liftReason, liftRequestedBy: req.user.id, liftRequestedAt: new Date().toISOString() }
      }
      if (from === 'lift-proposed' && (to === 'lifted' || to === 'active')) {
        if (String(idOf(originalDoc.liftRequestedBy)) === me) throw new APIError('A different staff member must decide this lift. You asked for it.', 403)
        if (to === 'active') return { ...kept, status: 'active', liftReason: null, liftRequestedBy: null, liftRequestedAt: null, decisionNote: note || originalDoc.decisionNote }
        return { ...kept, status: 'lifted', liftedBy: req.user.id, liftedAt: new Date().toISOString() }
      }
      throw new APIError('This change is not allowed. A restriction is approved or rejected, then lifted with a second approval.', 409)
    }],
    afterChange: [async ({ doc, previousDoc, req, operation }) => {
      if (operation !== 'update' || previousDoc?.status === doc.status || !['active', 'lifted'].includes(doc.status)) return
      if (previousDoc?.status === 'lift-proposed' && doc.status === 'active') return
      const account = await req.payload.findByID({ collection: 'accounts', id: idOf(doc.account), req, depth: 0, overrideAccess: true })
      const owner = Number(idOf(account.owner))
      if (doc.status === 'active') await addNotification(req.payload, req, owner, 'Account restricted', `Account ${account.accountNumber} is restricted. Please contact us.`, 'account')
      else await addNotification(req.payload, req, owner, 'Account restriction lifted', `The restriction on account ${account.accountNumber} has been lifted.`, 'account')
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'kind', type: 'select', required: true, options: [{ label: 'No debits (nothing may leave)', value: 'no-debits' }, { label: 'No credits (nothing may arrive)', value: 'no-credits' }, { label: 'No movement (both)', value: 'no-movement' }], access: { update: noField } },
    { name: 'reason', type: 'textarea', required: true, maxLength: 500, access: { update: noField }, admin: { description: 'Internal. Not shown to the customer.' } },
    { name: 'legalReference', type: 'text', maxLength: 80, access: { update: noField }, admin: { description: 'Court order, police case or FIC reference, if any.' } },
    { name: 'status', type: 'select', defaultValue: 'proposed', index: true, options: ['proposed', 'active', 'rejected', 'lift-proposed', 'lifted'], admin: { position: 'sidebar' } },
    { name: 'decisionNote', type: 'text', maxLength: 300 },
    { name: 'liftReason', type: 'textarea', maxLength: 500 },
    { name: 'requestedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'approvedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'approvedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'liftRequestedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'liftRequestedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'liftedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'liftedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
  ],
}
