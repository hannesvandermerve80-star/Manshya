import type { WidgetServerProps } from 'payload'
import { roleOf, STAFF_ROLES, type StaffRole } from '@/collections/banking-access'
import { PAGE_ACCESS } from '@/lib/staff-access'
import { staffPendingMfa } from '@/lib/staff-mfa'
import '../theme.css'

const roleName: Record<StaffRole, string> = { 'super-admin': 'Super admin', 'bank-admin': 'Bank admin', operations: 'Operations', 'branch-admin': 'Branch admin', teller: 'Teller', compliance: 'Compliance', risk: 'Risk', support: 'Customer support', hr: 'People and careers', treasury: 'Treasury', finance: 'Finance', audit: 'Audit', 'system-operator': 'System operator' }

type Action = { href: string; label: string; roles: readonly StaffRole[] }
// The staff pages each role works from (src/lib/staff-access.ts); a super admin sees all of them.
const actions: Action[] = [
  { href: '/staff/queue', label: 'Staff queue', roles: PAGE_ACCESS.queue },
  { href: '/staff/teller', label: 'Teller desk', roles: PAGE_ACCESS.teller },
  { href: '/staff/reports/ledger', label: 'Ledger and reconciliation', roles: PAGE_ACCESS.ledger },
  { href: '/staff/reports/financial-statements', label: 'Financial statements', roles: PAGE_ACCESS.financialStatements },
  { href: '/staff/reports/operations', label: 'Operations dashboard', roles: PAGE_ACCESS.operations },
  { href: '/staff/reports/treasury', label: 'Treasury', roles: PAGE_ACCESS.treasury },
  { href: '/staff/reports/settlement', label: 'Settlement reconciliation', roles: PAGE_ACCESS.settlement },
  { href: '/staff/reports/atm', label: 'ATM monitoring', roles: PAGE_ACCESS.atm },
  { href: '/staff/reports/incidents', label: 'Security incidents', roles: PAGE_ACCESS.incidents },
  { href: '/staff/reports/kyc-reviews', label: 'KYC reviews due', roles: PAGE_ACCESS.kycReviews },
  { href: '/admin/collections/fx-rates', label: 'Exchange rates', roles: ['treasury'] },
  { href: '/admin/collections/risk-flags', label: 'Risk flags', roles: ['risk'] },
  { href: '/admin/collections/admins', label: 'Staff accounts', roles: ['bank-admin'] },
  { href: '/staff/reports/compliance', label: 'Compliance report', roles: PAGE_ACCESS.compliance },
  { href: '/staff/reports/readiness', label: 'Production readiness', roles: PAGE_ACCESS.readiness },
  { href: '/staff/reports/gateway', label: 'Payment gateway', roles: PAGE_ACCESS.gateway },
  { href: '/staff/reports', label: 'Operations summary', roles: PAGE_ACCESS.reports },
  { href: '/admin/collections/support-requests', label: 'Customer enquiries', roles: ['support'] },
  { href: '/admin/collections/vacancies', label: 'Vacancies', roles: ['hr'] },
  { href: '/staff/security', label: 'Sign-in security', roles: STAFF_ROLES.filter(r => r !== 'super-admin') },
]

const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening')

/** Greeting band with the date in Lusaka and the staff pages for this person's role. */
export function WelcomeWidget({ req, user }: WidgetServerProps) {
  if (staffPendingMfa(user as never)) {
    const enrolled = Boolean((user as { mfaEnabledAt?: string | null } | null)?.mfaEnabledAt)
    return <section className="mb-card mb-welcome" aria-label="Confirm your sign-in">
      <div>
        <p className="mb-eyebrow">Manshya back office · access paused</p>
        <h2 className="mb-title">{enrolled ? 'Confirm your sign-in' : 'Set up two-step sign-in'}</h2>
        <p className="mb-sub">Staff access starts once this sign-in is confirmed with a code from your authenticator app. Until then you cannot see or change any records.</p>
      </div>
      <nav className="mb-actions" aria-label="Next step"><a className="mb-action mb-action--primary" href="/staff/security">{enrolled ? 'Enter your code' : 'Set it up now'}</a></nav>
    </section>
  }
  const role = roleOf({ user: user as never }) ?? 'support'
  const now = new Date()
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lusaka', hour: 'numeric', hourCycle: 'h23' }).format(now))
  const today = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lusaka', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now)
  const u = user as { name?: string | null; email?: string } | null
  const name = u?.name?.trim() || u?.email?.split('@')[0] || 'colleague'
  const mine = actions.filter(a => role === 'super-admin' || a.roles.includes(role)).filter(a => req?.payload?.collections?.vacancies || a.href !== '/admin/collections/vacancies')
  return <section className="mb-card mb-welcome" aria-label="Welcome">
    <div>
      <p className="mb-eyebrow">Manshya back office · {roleName[role]}</p>
      <h2 className="mb-title">{greeting(hour)}, {name}</h2>
      <p className="mb-sub">{today} (Lusaka). Every decision you take here is recorded with its money movement.</p>
    </div>
    {mine.length > 0 && <nav className="mb-actions" aria-label="Your staff pages">
      {mine.map((a, i) => <a key={a.href} className={`mb-action${i === 0 ? ' mb-action--primary' : ''}`} href={a.href}>{a.label}</a>)}
    </nav>}
  </section>
}
