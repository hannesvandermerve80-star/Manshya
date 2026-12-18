import type { Access, CollectionConfig, FieldAccess } from 'payload'
import { isStaff, noField, roleOf } from './banking-access'

// A staff member who has not yet passed the second sign-in step can read only their own record (the admin panel needs
// it), and change nothing; staff rights start once the session is confirmed (src/lib/staff-mfa.ts).
const readAdmins: Access = ({ req }) => isStaff(req) ? true : req.user?.collection === 'admins' ? { id: { equals: req.user.id } } : false
const isSuper: Access = ({ req }) => roleOf(req) === 'super-admin'
const serverOnly = { read: noField, create: noField, update: noField }
const selfOrStaff: FieldAccess = ({ req, doc }) => isStaff(req) || (req.user?.collection === 'admins' && doc?.id !== undefined && String(doc.id) === String(req.user.id))

export const Admins: CollectionConfig = {
  slug: 'admins',
  access: {
    create: async ({ req }) => roleOf(req) === 'super-admin' || (await req.payload.count({ collection: 'admins', overrideAccess: true })).totalDocs === 0,
    delete: isSuper,
    read: readAdmins,
    update: ({ req }) => roleOf(req) === 'super-admin' ? true : isStaff(req) ? { id: { equals: req.user.id } } : false,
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
    // Two-step sign-in (src/lib/staff-mfa.ts). Written only by the server, through /staff/security.
    { name: 'mfaEnabledAt', type: 'date', access: { read: selfOrStaff, create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'When this person set up their authenticator app. Empty: not set up yet. A super admin can reset it at /staff/security.' } },
    { name: 'mfaSecret', type: 'text', access: serverOnly, admin: { hidden: true } },
    { name: 'mfaPendingSecret', type: 'text', access: serverOnly, admin: { hidden: true } },
    { name: 'mfaLastStep', type: 'number', access: serverOnly, admin: { hidden: true } },
    { name: 'mfaRecovery', type: 'json', access: serverOnly, admin: { hidden: true } },
    { name: 'mfaSessions', type: 'json', access: serverOnly, admin: { hidden: true } },
    { name: 'mfaFailures', type: 'number', access: serverOnly, admin: { hidden: true } },
    { name: 'mfaLockedUntil', type: 'date', access: { read: selfOrStaff, create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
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
