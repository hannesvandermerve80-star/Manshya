import type { StaffRole } from '@/collections/banking-access'

/**
 * Which staff roles open which back-office page (and its exports). One list, used by the pages, their export routes,
 * the reports dashboard and the admin welcome panel. A super admin opens every page. Collection access (what a role
 * reads in the admin panel) is in each collection; both are summarised in docs/staff-roles.md.
 */
export const PAGE_ACCESS = {
  queue: ['operations', 'compliance'],
  teller: ['teller', 'branch-admin', 'operations'],
  /** The operations summary at /staff/reports: aggregate counts and today's totals, no customer names. */
  reports: ['operations', 'compliance', 'risk', 'teller', 'branch-admin', 'finance', 'treasury', 'audit', 'bank-admin'],
  /** Every transaction with its account number: only roles that read customer money records. */
  transactionsExport: ['operations', 'compliance', 'risk', 'teller', 'branch-admin', 'finance', 'audit'],
  ledger: ['operations', 'compliance', 'risk', 'finance', 'treasury', 'audit', 'bank-admin'],
  financialStatements: ['operations', 'compliance', 'risk', 'finance', 'treasury', 'audit', 'bank-admin'],
  operations: ['operations', 'compliance', 'risk', 'finance', 'treasury', 'audit', 'bank-admin'],
  treasury: ['treasury', 'finance', 'risk', 'compliance', 'audit', 'bank-admin'],
  settlement: ['treasury', 'finance', 'operations', 'risk', 'compliance', 'audit', 'bank-admin'],
  incidents: ['compliance', 'operations', 'system-operator', 'risk', 'audit', 'bank-admin'],
  atm: ['operations', 'compliance', 'finance', 'audit', 'system-operator', 'bank-admin'],
  atmGlobal: ['operations', 'compliance', 'risk', 'finance', 'treasury', 'audit', 'system-operator', 'bank-admin'],
  gateway: ['operations', 'compliance', 'system-operator'],
  compliance: ['compliance'],
  /** Production readiness: settings and health, no customer data. */
  readiness: ['bank-admin', 'system-operator', 'compliance', 'audit'],
  kycReviews: ['compliance', 'audit'],
} as const satisfies Record<string, readonly StaffRole[]>

export type StaffPage = keyof typeof PAGE_ACCESS
export const mayOpen = (page: StaffPage, role: StaffRole | null | undefined): role is StaffRole =>
  !!role && (role === 'super-admin' || (PAGE_ACCESS[page] as readonly StaffRole[]).includes(role))
/** The roles of a page with super admin first, for lists such as OPS_REPORT_ROLES. */
export const rolesFor = (page: StaffPage): readonly StaffRole[] => ['super-admin', ...PAGE_ACCESS[page]]
