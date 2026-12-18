import { randomBytes } from 'node:crypto'
import { APIError, type CollectionBeforeChangeHook } from 'payload'
import { isStaff, noField, roleOf, type StaffRole } from './banking-access'

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))

/**
 * Maker-checker for settings that govern money (fees, permissions): one staff member proposes, a different one approves
 * or rejects, once. `validate` turns the proposal into the stored fields (or throws). Decided records never change;
 * a new proposal replaces an old one, and every record stays as history.
 */
export function makerChecker(opts: { roles: StaffRole[]; prefix: string; what: string; validate: (data: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>> }): CollectionBeforeChangeHook {
  const allowed = (req: Parameters<typeof roleOf>[0]) => ['super-admin', ...opts.roles].includes(roleOf(req) ?? '')
  return async ({ data, operation, originalDoc, req }) => {
    if (!isStaff(req) || !allowed(req)) throw new APIError(`You cannot manage ${opts.what}.`, 403)
    if (operation === 'create') {
      const fields = await opts.validate(data)
      return { ...fields, reference: `${opts.prefix}-${randomBytes(5).toString('hex').toUpperCase()}`, status: 'proposed', proposedBy: req.user.id }
    }
    if (!originalDoc || originalDoc.status !== 'proposed') throw new APIError('This has already been decided and cannot be changed.', 409)
    if (data.status !== 'approved' && data.status !== 'rejected') throw new APIError('Approve or reject it.', 400)
    if (String(idOf(originalDoc.proposedBy)) === String(req.user.id)) throw new APIError('Someone other than the proposer must decide this.', 403)
    const note = String(data.decisionNote ?? '').trim()
    if (data.status === 'rejected' && note.length < 5) throw new APIError('Say why you are rejecting it.', 400)
    if (note.length > 200) throw new APIError('Keep the decision note to 200 characters.', 400)
    const { id: _id, createdAt: _c, updatedAt: _u, ...kept } = originalDoc as Record<string, unknown>
    return { ...kept, status: data.status, decisionNote: note || undefined, decidedBy: req.user.id, decidedAt: new Date().toISOString() }
  }
}

export const makerCheckerFields = [
  { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
  { name: 'status', type: 'select', defaultValue: 'proposed', index: true, options: ['proposed', 'approved', 'rejected'], admin: { position: 'sidebar' } },
  { name: 'decisionNote', type: 'text', maxLength: 200, admin: { position: 'sidebar' } },
  { name: 'proposedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
  { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
  { name: 'decidedAt', type: 'date', index: true, access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
] as const
