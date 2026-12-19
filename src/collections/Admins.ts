import { APIError, type Access, type CollectionConfig, type FieldAccess, type Where } from 'payload'
import { BANK_ADMIN_MANAGES, isStaff, noField, roleOf, STAFF_ROLES, type StaffRole } from './banking-access'

// A staff member who has not yet passed the second sign-in step can read only their own record (the admin panel needs
// it), and change nothing; staff rights start once the session is confirmed (src/lib/staff-mfa.ts).
const readAdmins: Access = ({ req }) => isStaff(req) ? true : req.user?.collection === 'admins' ? { id: { equals: req.user.id } } : false
const isSuper: Access = ({ req }) => roleOf(req) === 'super-admin'
/** The role stored on a staff record; a record with no role (from before roles existed) has full access. */
const storedRole = (doc: { role?: unknown } | null | undefined): StaffRole => (doc?.role as StaffRole | null | undefined) ?? 'super-admin'
const manages = (actor: StaffRole | null, role: StaffRole) => actor === 'super-admin' || (actor === 'bank-admin' && BANK_ADMIN_MANAGES.includes(role))
const staffAdmin: FieldAccess = ({ req }) => roleOf(req) === 'super-admin' || roleOf(req) === 'bank-admin'
const serverOnly = { read: noField, create: noField, update: noField }
const selfOrStaff: FieldAccess = ({ req, doc }) => isStaff(req) || (req.user?.collection === 'admins' && doc?.id !== undefined && String(doc.id) === String(req.user.id))

export const Admins: CollectionConfig = {
  slug: 'admins',
  access: {
    create: async ({ req }) => roleOf(req) === 'super-admin' || roleOf(req) === 'bank-admin' || (await req.payload.count({ collection: 'admins', overrideAccess: true })).totalDocs === 0,
    delete: isSuper,
    read: readAdmins,
    // A bank admin manages staff accounts other than super admins and bank admins (the hook checks again on the stored record).
    update: ({ req }) => {
      const role = roleOf(req)
      if (role === 'super-admin') return true
      if (role === 'bank-admin') return { or: [{ id: { equals: req.user!.id } }, { role: { in: [...BANK_ADMIN_MANAGES] } }] } as Where
      return isStaff(req) ? { id: { equals: req.user.id } } : false
    },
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
        { label: 'Bank admin (staff accounts and roles, oversight reports; no customer records)', value: 'bank-admin' },
        { label: 'Operations (approve applications, process payments and withdrawals)', value: 'operations' },
        { label: 'Branch admin (supervises the tellers and drawers of one branch)', value: 'branch-admin' },
        { label: 'Teller (record deposits, view accounts)', value: 'teller' },
        { label: 'Compliance (review risk flags, freeze accounts, reports)', value: 'compliance' },
        { label: 'Risk (fraud and risk monitoring, risk flags, exposure reports)', value: 'risk' },
        { label: 'Support (customer enquiries, read-only accounts)', value: 'support' },
        { label: 'HR (manage vacancies and job applications)', value: 'hr' },
        { label: 'Treasury (propose and approve exchange rates, currency positions)', value: 'treasury' },
        { label: 'Finance (general ledger and reports, read-only)', value: 'finance' },
        { label: 'Audit (read-only access to records and logs)', value: 'audit' },
        { label: 'System operator (ATM network, payment rails, technical incidents; no customer records)', value: 'system-operator' },
      ],
      access: { create: staffAdmin, update: staffAdmin },
      admin: { description: 'Controls what this employee can do. A super admin sets any role; a bank admin sets every role except super admin and bank admin. Nobody changes their own role. Accounts created before roles existed keep full access.' },
    },
    {
      name: 'branch', type: 'text', maxLength: 80, index: true, access: { create: staffAdmin, update: staffAdmin },
      admin: { description: 'For tellers and branch admins: the branch they work at (for example "Lusaka Cairo Road"). A teller with a branch always opens drawers there; a branch admin supervises drawers at their branch only.' },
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
    beforeChange: [async ({ data, operation, originalDoc, req }) => {
      if (operation === 'create') {
        const { totalDocs } = await req.payload.count({ collection: 'admins', overrideAccess: true })
        if (totalDocs === 0) return { ...data, role: 'super-admin' }
        const role = (data.role ?? 'operations') as StaffRole
        if (!STAFF_ROLES.includes(role)) throw new APIError('Choose a role.', 400)
        // Server code (seeding, scripts) creates staff without a signed-in user; anyone signed in is checked.
        if (req.user && !manages(roleOf(req), role)) throw new APIError('A bank admin cannot create a super admin or another bank admin.', 403)
        return { ...data, role }
      }
      const actor = roleOf(req)
      const self = String(originalDoc?.id) === String(req.user?.id)
      const before = storedRole(originalDoc)
      const roleChanged = data.role !== undefined && (data.role ?? 'super-admin') !== before
      const branchChanged = data.branch !== undefined && (data.branch || null) !== (originalDoc?.branch || null)
      if (roleChanged && self) throw new APIError('You cannot change your own role. Another administrator must do it.', 403)
      if (!self && actor === 'bank-admin') {
        // Staff administration only: a bank admin never takes over another account.
        if (!manages(actor, before)) throw new APIError('Only a super admin manages super admins and bank admins.', 403)
        if (roleChanged && !manages(actor, data.role as StaffRole)) throw new APIError('A bank admin cannot make anyone a super admin or a bank admin.', 403)
        if (data.email !== undefined && String(data.email).toLowerCase() !== String(originalDoc?.email ?? '').toLowerCase()) throw new APIError('A bank admin cannot change another person\u2019s email.', 403)
        if (data.password) throw new APIError('A bank admin cannot set another person\u2019s password. They reset it themselves from the sign-in page.', 403)
      }
      if (roleChanged && !STAFF_ROLES.includes(data.role as StaffRole)) throw new APIError('Choose a role.', 400)
      if (roleChanged || branchChanged) req.context.staffChange = { before, after: roleChanged ? data.role : before, branchBefore: originalDoc?.branch ?? null, branchAfter: branchChanged ? data.branch || null : originalDoc?.branch ?? null }
      return data
    }],
    afterChange: [async ({ doc, operation, req }) => {
      const actorId = isStaff(req) ? req.user.id : undefined
      if (operation === 'create') {
        if (actorId === undefined) return doc
        await req.payload.create({ collection: 'staff-security-events', req, overrideAccess: true, depth: 0, data: { admin: doc.id, actor: actorId as number, event: 'staff-created', detail: `role ${doc.role ?? 'super-admin'}${doc.branch ? `, branch ${doc.branch}` : ''}`.slice(0, 200) } })
        return doc
      }
      const change = req.context.staffChange as { before: string; after: string; branchBefore: string | null; branchAfter: string | null } | undefined
      if (!change) return doc
      req.context.staffChange = undefined
      await req.payload.create({ collection: 'staff-security-events', req, overrideAccess: true, depth: 0, data: { admin: doc.id, actor: actorId as number, event: 'staff-role-changed', detail: `role ${change.before} → ${change.after}; branch ${change.branchBefore ?? 'none'} → ${change.branchAfter ?? 'none'}`.slice(0, 200) } })
      return doc
    }],
  },
  versions: false,
}
