import { randomBytes } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { noField, staffField, ownerOrRoles, CUSTOMER_SERVICE, superAdminOnly, hasRole } from './banking-access'
import { supportTopics, validateSupport } from '../lib/support-validation'

export const SupportRequests: CollectionConfig = {
  slug: 'support-requests',
  admin: { group: 'Customer support', useAsTitle: 'reference', defaultColumns: ['reference', 'topic', 'name', 'status', 'createdAt'] },
  access: {
    create: ({ req }) => req.context.publicSupportRequest === true,
    read: ownerOrRoles(...CUSTOMER_SERVICE), update: hasRole('support', 'operations', 'compliance'), delete: superAdminOnly,
  },
  hooks: {
    beforeValidate: [({ data, operation, originalDoc, req }) => {
      if (!data) return data
      const merged = { ...originalDoc, ...data }
      // An account name (the customer's own, as at sign-up) or a name already accepted on this request stays valid.
      const errors = validateSupport(merged, { accountName: (req.user?.collection === 'users' && merged.name === req.user.name) || (operation === 'update' && merged.name === originalDoc?.name) })
      if (Object.keys(errors).length) throw new APIError(Object.values(errors)[0], 400)
      if (operation === 'create') {
        data.reference = `MNS-${randomBytes(6).toString('hex').toUpperCase()}`
        data.status = 'new'
        data.owner = req.user?.collection === 'users' ? req.user.id : null
      }
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'owner', type: 'relationship', relationTo: 'users', index: true, access: { create: noField, update: noField } },
    { name: 'name', type: 'text', required: true, maxLength: 100 },
    { name: 'email', type: 'email', required: true },
    { name: 'topic', type: 'select', options: [...supportTopics], required: true },
    { name: 'message', type: 'textarea', required: true, minLength: 10, maxLength: 3000 },
    { name: 'consent', type: 'checkbox', required: true },
    { name: 'status', type: 'select', defaultValue: 'new', options: ['new', 'in-progress', 'closed'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'reply', type: 'textarea', maxLength: 3000, access: { create: noField, update: staffField }, admin: { description: 'Customer-visible reply. Do not include internal or confidential notes.' } },
  ],
}
