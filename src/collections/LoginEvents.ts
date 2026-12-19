import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

/** Every customer sign-in and failed attempt, written only by the server and never changed (security audit trail). */
export const LoginEvents: CollectionConfig = {
  slug: 'login-events',
  admin: { group: 'Security', useAsTitle: 'label', defaultColumns: ['user', 'outcome', 'newDevice', 'label', 'ip', 'createdAt'], description: 'Customer sign-ins. Failed attempts for unknown emails keep only a keyed hash of the email.' },
  access: { create: () => false, read: hasRole('support', 'compliance', 'risk', 'operations', 'audit'), update: () => false, delete: () => false },
  fields: [
    { name: 'user', type: 'relationship', relationTo: 'users', index: true },
    { name: 'emailHash', type: 'text', index: true, admin: { hidden: true } },
    { name: 'outcome', type: 'select', required: true, index: true, options: ['success', 'failed'] },
    { name: 'newDevice', type: 'checkbox', defaultValue: false, index: true },
    { name: 'device', type: 'relationship', relationTo: 'devices' },
    { name: 'label', type: 'text', maxLength: 80 },
    { name: 'ip', type: 'text', maxLength: 64 },
  ],
}
