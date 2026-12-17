import type { Access, CollectionConfig } from 'payload'
import { roleOf } from './banking-access'

const isPayloadAdmin: Access = ({ req }) => req.user?.collection === 'admins'
const isSuper: Access = ({ req }) => roleOf(req) === 'super-admin'

export const Admins: CollectionConfig = {
  slug: 'admins',
  access: {
    create: async ({ req }) => roleOf(req) === 'super-admin' || (await req.payload.count({ collection: 'admins', overrideAccess: true })).totalDocs === 0,
    delete: isSuper,
    read: isPayloadAdmin,
    update: ({ req }) => roleOf(req) === 'super-admin' ? true : req.user?.collection === 'admins' ? { id: { equals: req.user.id } } : false,
  },
  admin: {
    group: 'Administration',
    useAsTitle: 'email',
    defaultColumns: ['email', 'role', 'updatedAt'],
  },
  auth: true,
  fields: [
    {
      name: 'role', type: 'select', defaultValue: 'operations', options: [
        { label: 'Super admin (everything)', value: 'super-admin' },
        { label: 'Operations (approve applications, process payments and withdrawals)', value: 'operations' },
        { label: 'Teller (record deposits, view accounts)', value: 'teller' },
        { label: 'Compliance (review risk flags, freeze accounts, reports)', value: 'compliance' },
        { label: 'Support (customer enquiries, read-only accounts)', value: 'support' },
        { label: 'HR (manage vacancies and job applications)', value: 'hr' },
        { label: 'Treasury (propose and approve exchange rates, currency positions)', value: 'treasury' },
        { label: 'Finance (general ledger and reports, read-only)', value: 'finance' },
        { label: 'Audit (read-only access to records and logs)', value: 'audit' },
      ],
      access: { create: ({ req }) => roleOf(req) === 'super-admin', update: ({ req }) => roleOf(req) === 'super-admin' },
      admin: { description: 'Controls what this employee can do. Only a super admin can change it. Accounts created before roles existed keep full access.' },
    },
  ],
  hooks: {
    beforeChange: [async ({ data, operation, req }) => {
      if (operation !== 'create') return data
      const { totalDocs } = await req.payload.count({ collection: 'admins', overrideAccess: true })
      return totalDocs === 0 ? { ...data, role: 'super-admin' } : data
    }],
  },
  versions: false,
}
