import { redirect } from 'next/navigation'
import { roleOf, type StaffRole } from '@/collections/banking-access'
import { STAFF_MFA_PAGE, staffPendingMfa } from './staff-mfa'

/** For staff pages: the staff role, or null; a staff member who still has to do the second sign-in step goes there. */
export function staffRoleFor(user: unknown): StaffRole | null {
  if (staffPendingMfa(user as never)) redirect(STAFF_MFA_PAGE)
  return roleOf({ user: user as never })
}
