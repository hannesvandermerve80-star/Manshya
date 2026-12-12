import type { WidgetServerProps } from 'payload'
import { isBankingLive, payoutsPaused } from '@/lib/ledger'
import { activeCardNetwork } from '@/lib/card-network'
import { activeGateway } from '@/lib/payment-gateway'
import '../theme.css'

type Pill = 'ok' | 'warn' | 'off' | 'info'
/**
 * An adapter row from what the deployment will actually accept (the same selector the message routes use), not from
 * the setting alone: a name with no adapter, or the sandbox in production, is configured but not accepting messages.
 */
function adapterRow(setting: string | undefined, active: boolean): [string, Pill] {
  const name = (setting ?? '').trim().toLowerCase()
  if (!name) return ['Not connected', 'info']
  if (!active) return ['Configured, not accepting', 'warn']
  return name === 'mock' ? ['Sandbox', 'info'] : [name, 'ok']
}
/**
 * Service switches for this deployment, read from configuration names only (never their values). Money services and
 * payouts come first: they decide whether customers can move money right now.
 */
export function SystemStatusWidget(_props: WidgetServerProps) {
  const live = isBankingLive(), paused = payoutsPaused()
  const card = adapterRow(process.env.CARD_NETWORK, activeCardNetwork() !== null)
  const gateway = adapterRow(process.env.PAYMENT_GATEWAY, activeGateway() !== null)
  const email = Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM)
  const rows: [string, string, Pill][] = [
    ['Money services', live ? 'Live' : 'Off', live ? 'ok' : 'off'],
    ['Payouts', paused ? 'Paused' : live ? 'Open' : 'Off', paused ? 'warn' : live ? 'ok' : 'off'],
    ['Card network', ...card],
    ['Payment gateway', ...gateway],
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
