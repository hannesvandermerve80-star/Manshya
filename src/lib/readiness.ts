/**
 * Production readiness (Phase 10, part 4): what the running bank can check about itself, judged from its settings and a
 * few facts read from the database. Pure: the facts are gathered by readiness-server.ts. Never returns a secret's value,
 * only whether it is set and well formed.
 *
 * A check is pass, warn (works, but should be fixed before launch or watched), fail (a launch blocker) or info.
 * Integrations are labelled live, sandbox, pending external (no provider contract or credentials yet) or off.
 * Licences and regulatory approvals cannot be checked by software: docs/production-readiness.md lists them.
 */
export type Status = 'pass' | 'warn' | 'fail' | 'info'
export type Check = { id: string; area: string; title: string; status: Status; detail: string }
export type IntegrationStatus = 'live' | 'sandbox' | 'pending-external' | 'off'
export type Integration = { id: string; name: string; status: IntegrationStatus; detail: string }

export type Facts = {
  env: Record<string, string | undefined>
  database: { file: string | null; remote: boolean; journalMode: string | null; bytes: number | null }
  reconciliation: { ok: boolean; failed: string[] }
  staff: { total: number; withoutMfa: number; superAdmins: number }
  backup: { at: string; books: boolean; encrypted: boolean } | null
  fx: { pair: string; ageHours: number | null }[]
  overdueReconciliations: string[]
  openCriticalIncidents: number
  request: { realIp: boolean; forwardedFor: boolean }
  now: Date
}

const set = (env: Facts['env'], ...names: string[]) => names.every(n => !!(env[n] ?? '').trim())
const hours = (env: Facts['env'], name: string, d: number, min = 1, max = 168) => { const n = Number(env[name]); return Number.isFinite(n) && n >= min && n <= max ? n : d }

export function readinessChecks(f: Facts): Check[] {
  const e = f.env, c: Check[] = []
  const add = (area: string, id: string, title: string, status: Status, detail: string) => c.push({ id, area, title, status, detail })
  const production = e.NODE_ENV === 'production'

  // Platform.
  add('Platform', 'node-env', 'Running a production build', production ? 'pass' : 'fail', production ? 'NODE_ENV is production.' : `NODE_ENV is ${e.NODE_ENV || 'not set'}: sandbox adapters and test shortcuts are not refused.`)
  const secretLen = (e.PAYLOAD_SECRET ?? '').length
  add('Platform', 'secret', 'Application secret is long enough', secretLen >= 32 ? 'pass' : 'fail', secretLen >= 32 ? 'PAYLOAD_SECRET is set (32 characters or more).' : 'PAYLOAD_SECRET is missing or shorter than 32 characters. Generate one with: openssl rand -hex 32')
  const db = f.database
  add('Platform', 'database', 'Database is a local file on persistent storage', db.remote ? 'fail' : !db.file ? 'fail' : db.file.startsWith('/tmp/') ? 'fail' : 'pass',
    db.remote ? 'DATABASE_URL is a remote database: money services refuse to run there.' : !db.file ? 'DATABASE_URL is not set.' : db.file.startsWith('/tmp/') ? `The database is under /tmp (${db.file}), which does not survive a restart.` : `${db.file}${db.bytes !== null ? `, ${(db.bytes / 1048576).toFixed(1)} MB` : ''}.`)
  add('Platform', 'wal', 'Database in WAL mode', db.journalMode === 'wal' ? 'pass' : 'warn', db.journalMode === 'wal' ? 'Readers do not block the ledger; backups are consistent while it posts.' : `Journal mode is ${db.journalMode ?? 'unknown'}.`)
  const region = (e.RAILWAY_REPLICA_REGION || e.HOSTING_REGION || '').trim()
  const inSa = /africa|af-south|za-|south ?africa|johannesburg|cape ?town/i.test(region)
  add('Platform', 'region', 'Hosted in South Africa', inSa ? 'pass' : 'fail', inSa ? `Region ${region}.` : `Region ${region || 'unknown'}. The brief requires the primary infrastructure and production databases in South Africa. Railway, which hosts Manshya now, has no African region: this needs a move to a provider with a South African region.`)
  add('Platform', 'proxy-ip', 'The platform passes the client address', f.request.realIp ? 'pass' : 'warn', f.request.realIp ? 'This request arrived with x-real-ip, which the rate limits use. Confirm with the provider that its proxy sets (and overwrites) it.' : 'This request had no x-real-ip header, so rate limits fall back to the last x-forwarded-for entry. Confirm what the provider\u2019s proxy sets.')

  // Ledger.
  add('Ledger', 'reconciliation', 'Ledger reconciles (trial balance, customer balances, cut-over)', f.reconciliation.ok ? 'pass' : 'fail', f.reconciliation.ok ? 'Every check on /staff/reports/ledger passes.' : `Failing: ${f.reconciliation.failed.slice(0, 5).join('; ')}. A failing reconciliation is an incident.`)
  add('Ledger', 'banking-live', 'Money services', 'info', e.BANKING_LIVE === 'true' ? `On${e.PAYOUTS_PAUSED === 'true' ? ', payouts paused (PAYOUTS_PAUSED)' : ''}.` : 'Off (BANKING_LIVE is not true): no money moves.')

  // Security.
  add('Security', 'staff-mfa', 'Every staff account has two-step sign-in set up', f.staff.withoutMfa === 0 ? 'pass' : 'warn', f.staff.withoutMfa === 0 ? `${f.staff.total} staff account${f.staff.total === 1 ? "" : "s"}, all enrolled.` : `${f.staff.withoutMfa} of ${f.staff.total} staff accounts have not set it up (they have no staff rights until they do).`)
  add('Security', 'super-admins', 'At least two super admins', f.staff.superAdmins >= 2 ? 'pass' : f.staff.superAdmins === 1 ? 'warn' : 'fail', f.staff.superAdmins >= 2 ? `${f.staff.superAdmins} super admins.` : f.staff.superAdmins === 1 ? 'Only one super admin: nobody else can reset their two-step sign-in or change their role.' : 'No super admin.')
  add('Security', 'admin-password', 'First-admin password removed from settings', set(e, 'ADMIN_PASSWORD') ? 'warn' : 'pass', set(e, 'ADMIN_PASSWORD') ? 'ADMIN_PASSWORD is still set. Remove it now that the first super admin exists.' : 'ADMIN_PASSWORD is not set.')
  const otpOff = (e.OTP_VERIFICATION ?? '').trim().toLowerCase() === 'off'
  const delivery = set(e, 'RESEND_API_KEY', 'EMAIL_FROM') || set(e, 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN')
  add('Security', 'otp', 'Customer verification codes on and deliverable', otpOff ? 'fail' : delivery ? 'pass' : 'fail', otpOff ? 'OTP_VERIFICATION=off: customers sign in and approve payments without a code.' : delivery ? 'Codes are required and can be sent by email or SMS.' : 'Codes are required but neither email (RESEND_API_KEY, EMAIL_FROM) nor SMS (Twilio) is set up, so customers cannot receive them (new devices cannot be confirmed).')
  add('Security', 'otp-console', 'Codes never printed to the log', e.OTP_DELIVERY === 'console' ? 'warn' : 'pass', e.OTP_DELIVERY === 'console' ? 'OTP_DELIVERY=console (refused on Railway, but remove it).' : 'OTP_DELIVERY is not console.')
  add('Security', 'incidents', 'No open critical security incidents', f.openCriticalIncidents === 0 ? 'pass' : 'warn', f.openCriticalIncidents === 0 ? 'None open.' : `${f.openCriticalIncidents} critical incident(s) open: /staff/reports/incidents.`)

  // Backups.
  const keyOk = /^[0-9a-fA-F]{64}$/.test((e.BACKUP_ENCRYPTION_KEY ?? '').trim())
  add('Backups', 'backup-config', 'Automatic encrypted backups set up', set(e, 'BACKUP_DIR') && keyOk ? 'pass' : 'fail', set(e, 'BACKUP_DIR') && keyOk ? 'BACKUP_DIR and a well-formed BACKUP_ENCRYPTION_KEY are set.' : `${set(e, 'BACKUP_DIR') ? '' : 'BACKUP_DIR is not set. '}${keyOk ? '' : 'BACKUP_ENCRYPTION_KEY is missing or not 64 hex characters.'}`.trim())
  const interval = hours(e, 'BACKUP_INTERVAL_HOURS', 6)
  const age = f.backup ? (f.now.getTime() - Date.parse(f.backup.at)) / 3_600_000 : null
  add('Backups', 'backup-recent', 'A recent backup passed the books audit', !f.backup ? 'fail' : age! > 2 * interval ? 'fail' : !f.backup.books || !f.backup.encrypted ? 'warn' : 'pass',
    !f.backup ? 'No backup found in BACKUP_DIR.' : `Last backup ${age!.toFixed(1)} h ago${age! > 2 * interval ? ` (more than twice the ${interval} h interval)` : ''}; ${f.backup.encrypted ? 'encrypted' : 'NOT encrypted'}; books audit ${f.backup.books ? 'passed' : 'FAILED'}.`)
  add('Backups', 'backup-offsite', 'Copies in a second region', 'warn', 'The application cannot see copies made outside its volume. Until encrypted copies go to storage in a second region, disaster recovery does not survive losing the volume or the region (docs/backup-recovery.md).')

  // Operations.
  const maxAge = hours(e, 'FX_RATE_MAX_AGE_HOURS', 24)
  const stale = f.fx.filter(x => x.ageHours === null || x.ageHours > maxAge)
  add('Operations', 'fx-rates', 'Approved exchange rates are fresh (rand and kwacha)', stale.length === 0 ? 'pass' : 'warn', stale.length === 0 ? `Both directions approved within ${maxAge} h.` : `No fresh approved rate for ${stale.map(x => x.pair).join(', ')}: transfers between rand and kwacha are refused until treasury approves one.`)
  add('Operations', 'settlement', 'Settlement accounts reconciled on time', f.overdueReconciliations.length === 0 ? 'pass' : 'warn', f.overdueReconciliations.length === 0 ? 'Every settlement account is reconciled within RECON_OVERDUE_DAYS.' : `Overdue: ${f.overdueReconciliations.join(', ')} (/staff/reports/settlement).`)
  add('Operations', 'za-contact', 'South African contact details published', set(e, 'NEXT_PUBLIC_ZA_PHONE', 'NEXT_PUBLIC_ZA_ADDRESS') ? 'pass' : 'warn', set(e, 'NEXT_PUBLIC_ZA_PHONE', 'NEXT_PUBLIC_ZA_ADDRESS') ? 'Phone and address are set.' : 'NEXT_PUBLIC_ZA_PHONE and NEXT_PUBLIC_ZA_ADDRESS are needed for the South African pages.')
  add('Operations', 'scheduler', 'Scheduled transfers and interest run', e.BANKING_LIVE === 'true' && e.SCHEDULER !== 'off' ? 'pass' : 'info', e.BANKING_LIVE === 'true' && e.SCHEDULER !== 'off' ? 'Every 15 minutes in the running bank.' : 'Not running (money services off, or SCHEDULER=off).')
  return c
}

export function integrations(env: Facts['env']): Integration[] {
  const production = env.NODE_ENV === 'production'
  const name = (v?: string) => (v ?? '').trim().toLowerCase()
  const gateway = name(env.PAYMENT_GATEWAY), network = name(env.CARD_NETWORK), processor = name(env.CARD_PROCESSOR)
  const sandbox = (v: string) => v === 'mock' || v.endsWith('-sandbox')
  return [
    { id: 'payment-gateway', name: 'Bank transfers and mobile money (payment gateway)', status: !gateway ? 'pending-external' : sandbox(gateway) ? 'sandbox' : 'live',
      detail: !gateway ? 'No provider adapter: incoming EFT and mobile money are recorded by staff. A provider contract and credentials are needed.' : sandbox(gateway) ? `Sandbox adapter (${gateway})${production ? ', refused in production' : ''}.` : `Adapter ${gateway}.` },
    { id: 'card-network', name: 'Card authorisations (card network)', status: !network ? 'pending-external' : sandbox(network) ? 'sandbox' : 'live',
      detail: !network ? 'No card network connection. Only the simulator and an ISO 8583 sandbox exist; a processor contract is needed.' : `${sandbox(network) ? 'Sandbox' : 'Adapter'} ${network}${sandbox(network) && production ? ', refused in production' : ''}.` },
    { id: 'card-processor', name: 'Card issuing (Mastercard Processing)', status: !processor ? 'off' : processor.endsWith('-sandbox') ? 'sandbox' : 'live',
      detail: !processor ? 'Not connected: staff issue card records only.' : processor.endsWith('-sandbox') ? 'Mastercard Processing sandbox. Production needs a programme agreement and production keys.' : `Adapter ${processor}.` },
    { id: 'email', name: 'Email (codes and alerts)', status: env.RESEND_API_KEY && env.EMAIL_FROM ? 'live' : 'off', detail: env.RESEND_API_KEY && env.EMAIL_FROM ? 'Resend is set up.' : 'RESEND_API_KEY and EMAIL_FROM are not set.' },
    { id: 'sms', name: 'SMS (codes)', status: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? 'live' : 'off', detail: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? 'Twilio is set up.' : 'Twilio is not set up.' },
    { id: 'whatsapp', name: 'WhatsApp applications', status: env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_APP_SECRET ? 'live' : 'off', detail: env.WHATSAPP_ACCESS_TOKEN ? 'WhatsApp Cloud API is set up.' : 'Not set up.' },
    { id: 'push', name: 'Phone alerts (web push)', status: env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? 'live' : 'off', detail: env.VAPID_PUBLIC_KEY ? 'VAPID keys are set.' : 'Not set up.' },
    { id: 'fx-reference', name: 'Reference exchange rates (display only)', status: env.FX_RATES_URL ? 'live' : 'off', detail: env.FX_RATES_URL ? 'A rates feed is set. Display only: conversions use rates approved by treasury.' : 'No feed: the FX page shows no rates. Conversions still use treasury-approved rates.' },
  ]
}

export const summarise = (checks: Check[]) => ({ pass: checks.filter(c => c.status === 'pass').length, warn: checks.filter(c => c.status === 'warn').length, fail: checks.filter(c => c.status === 'fail').length })
