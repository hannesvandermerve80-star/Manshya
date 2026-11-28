import type { CollectionConfig } from 'payload'

export const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email', group: 'Banking applications' },
  auth: {
    tokenExpiration: 60 * 60 * 2, maxLoginAttempts: 5, lockTime: 10 * 60 * 1000,
  },
  access: {
    admin: () => false,
    create: ({ req }) => req.user?.collection === 'admins' || req.context.publicSignup === true,
    read: ({ req }) => req.user?.collection === 'admins' ? true : req.user?.collection === 'users' ? { id: { equals: req.user.id } } : false,
    update: ({ req }) => req.user?.collection === 'admins' ? true : req.user?.collection === 'users' && req.context.accountMutation === true ? { id: { equals: req.user.id } } : false,
    delete: ({ req }) => req.user?.collection === 'admins',
  },
  fields: [{ name: 'name', type: 'text', required: true, maxLength: 100 }],
}
