import type { CollectionConfig } from 'payload'
import { noField, ownerOrRoles, CUSTOMER_SERVICE } from './banking-access'

export const Notifications: CollectionConfig = {
  slug: 'notifications',
  admin: { group: 'Customer support', useAsTitle: 'title', defaultColumns: ['title', 'owner', 'kind', 'createdAt'] },
  access: { create: () => false, read: ownerOrRoles(...CUSTOMER_SERVICE), update: () => false, delete: () => false },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'title', type: 'text', required: true },
    { name: 'body', type: 'textarea', required: true },
    { name: 'kind', type: 'select', defaultValue: 'info', options: ['money', 'security', 'account', 'card', 'info'] },
    { name: 'readAt', type: 'date' },
  ],
}
