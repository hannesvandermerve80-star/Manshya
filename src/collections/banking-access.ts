import type { Access, FieldAccess, Where } from 'payload'

export const staff: Access = ({ req }) => req.user?.collection === 'admins'
export const ownerOrStaff: Access = ({ req }) => {
  if (req.user?.collection === 'admins') return true
  if (req.user?.collection !== 'users') return false
  return { owner: { equals: req.user.id } }
}
export const staffField: FieldAccess = ({ req }) => req.user?.collection === 'admins'
export const noField: FieldAccess = () => false
export const editableDraft: Access = ({ req }) => {
  if (req.user?.collection === 'admins') return true
  if (req.user?.collection !== 'users' || req.context.applicationMutation !== true) return false
  return { and: [{ owner: { equals: req.user.id } }, { status: { in: ['draft', 'needs-information'] } }] } as Where
}

/** Staff roles. Admins created before roles existed (no role set) keep full access. */
export type StaffRole = 'super-admin' | 'operations' | 'teller' | 'compliance' | 'support' | 'hr' | 'treasury' | 'finance' | 'audit'
export const roleOf = (req: { user?: { collection?: string; role?: string | null } | null }): StaffRole | null =>
  req.user?.collection === 'admins' ? ((req.user.role as StaffRole | null | undefined) ?? 'super-admin') : null
export const hasRole = (...roles: StaffRole[]): Access => ({ req }) => { const r = roleOf(req); return r === 'super-admin' || (r !== null && roles.includes(r)) }
export const hasRoleField = (...roles: StaffRole[]): FieldAccess => ({ req }) => { const r = roleOf(req); return r === 'super-admin' || (r !== null && roles.includes(r)) }
