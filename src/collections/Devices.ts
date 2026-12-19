import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

/**
 * Customers' devices (browsers and phones), written only by the server. Customers see and revoke theirs through the
 * app; staff can read them for support and investigations. Only an HMAC of the device id is stored.
 */
export const Devices: CollectionConfig = {
  slug: 'devices',
  admin: { group: 'Security', useAsTitle: 'label', defaultColumns: ['user', 'label', 'status', 'lastSeenAt', 'firstSeenAt'], description: 'Devices customers sign in from. A new device cannot move money to others until confirmed or 24 hours old.' },
  access: { create: () => false, read: hasRole('support', 'compliance', 'risk', 'operations', 'audit'), update: () => false, delete: () => false },
  fields: [
    { name: 'user', type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'idHash', type: 'text', required: true, unique: true, index: true, admin: { hidden: true } },
    { name: 'label', type: 'text', maxLength: 80 },
    { name: 'status', type: 'select', defaultValue: 'new', index: true, options: [{ label: 'New (limited)', value: 'new' }, { label: 'Trusted', value: 'trusted' }, { label: 'Revoked', value: 'revoked' }] },
    { name: 'trustedBy', type: 'select', options: ['first-device', 'code', 'time'] },
    { name: 'trustedAt', type: 'date' },
    { name: 'revokedAt', type: 'date' },
    { name: 'firstSeenAt', type: 'date', index: true },
    { name: 'lastSeenAt', type: 'date', index: true },
    { name: 'firstIp', type: 'text', maxLength: 64 },
    { name: 'lastIp', type: 'text', maxLength: 64 },
  ],
}
