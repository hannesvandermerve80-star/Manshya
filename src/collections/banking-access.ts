import type { Access, FieldAccess, Where } from 'payload'
import { isStaffUser } from '../lib/staff-mfa'

/**
 * Staff rights need a staff account whose session passed the second sign-in step (src/lib/staff-mfa.ts). Use isStaff
 * (or roleOf) for every staff check; never test req.user.collection === 'admins' on its own.
 */
export function isStaff<R extends { user?: unknown }>(req: R): req is R & { user: NonNullable<R['user']> } { return isStaffUser(req.user as never) }
export const staff: Access = ({ req }) => isStaff(req)
export const ownerOrStaff: Access = ({ req }) => {
  if (isStaff(req)) return true
  if (req.user?.collection !== 'users') return false
  return { owner: { equals: req.user.id } }
}
export const staffField: FieldAccess = ({ req }) => isStaff(req)
export const noField: FieldAccess = () => false
export const editableDraft: Access = ({ req }) => {
  // Staff edit applications only in operations and compliance (application decisions have their own checks).
  if (isStaff(req)) return ['super-admin', 'operations', 'compliance'].includes(roleOf(req) ?? '')
  if (req.user?.collection !== 'users' || req.context.applicationMutation !== true) return false
  return { and: [{ owner: { equals: req.user.id } }, { status: { in: ['draft', 'needs-information'] } }] } as Where
}

/** Staff roles. Admins created before roles existed (no role set) keep full access. */
export type StaffRole = 'super-admin' | 'operations' | 'teller' | 'compliance' | 'support' | 'hr' | 'treasury' | 'finance' | 'audit'
export const roleOf = (req: { user?: { collection?: string; role?: string | null } | null }): StaffRole | null =>
  req.user && isStaffUser(req.user as never) ? ((req.user.role as StaffRole | null | undefined) ?? 'super-admin') : null
export const hasRole = (...roles: StaffRole[]): Access => ({ req }) => { const r = roleOf(req); return r === 'super-admin' || (r !== null && roles.includes(r)) }
export const hasRoleField = (...roles: StaffRole[]): FieldAccess => ({ req }) => { const r = roleOf(req); return r === 'super-admin' || (r !== null && roles.includes(r)) }

/**
 * Customer records: the customer reads their own; staff read them only in the roles whose job needs them. The access
 * matrix is in docs/staff-roles.md; super admins always pass.
 */
export const ownerOrRoles = (...roles: StaffRole[]): Access => ({ req }) => {
  if (hasRole(...roles)({ req } as never)) return true
  if (isStaff(req)) return false
  if (req.user?.collection !== 'users') return false
  return { owner: { equals: req.user.id } }
}
/** Super admins only. */
export const superAdminOnly: Access = ({ req }) => roleOf(req) === 'super-admin'

// Who works with which customer data (see docs/staff-roles.md).
export const CUSTOMER_SERVICE: StaffRole[] = ['operations', 'compliance', 'support', 'audit']
export const MONEY_READERS: StaffRole[] = ['operations', 'compliance', 'support', 'teller', 'finance', 'audit']
export const LEDGER_READERS: StaffRole[] = ['operations', 'compliance', 'finance', 'treasury', 'audit']
