import type { WidgetServerProps } from 'payload'
import { isBankingLive, payoutsPaused } from '@/lib/ledger'
import '../theme.css'

type Pill = 'ok' | 'warn' | 'off' | 'info'
/**
 * Service switches for this deployment, read from configuration names only (never their values). Money services and
 * payouts come first: they decide whether customers can move money right now.
 */
export function SystemStatusWidget(_props: WidgetServerProps) {
  const live = isBankingLive(), paused = payoutsPaused()
  const card = (process.env.CARD_NETWORK ?? '').trim().toLowerCase()
  const gateway = (process.env.PAYMENT_GATEWAY ?? '').trim().toLowerCase()
  const email = Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM)
  const rows: [string, string, Pill][] = [
    ['Money services', live ? 'Live' : 'Off', live ? 'ok' : 'off'],
    ['Payouts', paused ? 'Paused' : live ? 'Open' : 'Off', paused ? 'warn' : live ? 'ok' : 'off'],
    ['Card network', card ? (card === 'mock' ? 'Sandbox' : card) : 'Not connected', card && card !== 'mock' ? 'ok' : 'info'],
    ['Payment gateway', gateway ? (gateway === 'mock' ? 'Sandbox' : gateway) : 'Not connected', gateway && gateway !== 'mock' ? 'ok' : 'info'],
    ['Customer email', email ? 'Configured' : 'Not configured', email ? 'ok' : 'warn'],
  ]
  return <section className="mb-card" aria-labelledby="mb-status-title">
    <h2 id="mb-status-title" className="mb-section-title">System status</h2>
    <ul className="mb-status">
      {rows.map(([label, value, tone]) => <li key={label}><span>{label}</span><span className={`mb-pill mb-pill--${tone}`}>{value}</span></li>)}
    </ul>
    <p className="mb-foot">Check the trial balance and reconciliation on the <a href="/staff/reports/ledger">ledger page</a>. A failing reconciliation is an incident.</p>
  </section>
}
