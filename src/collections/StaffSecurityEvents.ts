import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

/**
 * Privileged-access log: every second-step event for staff (set up, confirmed, failed, locked, recovery code used,
 * reset by a super admin). Written only by the server; nobody can change or delete an entry.
 */
export const StaffSecurityEvents: CollectionConfig = {
  slug: 'staff-security-events',
  admin: { group: 'Security', useAsTitle: 'event', defaultColumns: ['event', 'admin', 'actor', 'ip', 'createdAt'], description: 'Written automatically. Read only.' },
  access: { read: hasRole('compliance', 'audit', 'bank-admin'), create: () => false, update: () => false, delete: () => false },
  fields: [
    { name: 'admin', type: 'relationship', relationTo: 'admins', required: true, index: true },
    { name: 'event', type: 'select', required: true, index: true, options: ['mfa-setup-started', 'mfa-enrolled', 'mfa-confirmed', 'mfa-failed', 'mfa-locked', 'recovery-used', 'mfa-reset', 'report-exported', 'staff-created', 'staff-role-changed'] },
    { name: 'actor', type: 'relationship', relationTo: 'admins', admin: { description: 'For a reset or a staff change: the super admin or bank admin who did it.' } },
    { name: 'detail', type: 'text' },
    { name: 'ip', type: 'text' },
  ],
}
