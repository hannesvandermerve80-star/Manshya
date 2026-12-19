import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const r = await import('../src/lib/readiness.ts')
const now = new Date('2026-12-19T20:00:00Z')
const good = {
  env: { NODE_ENV: 'production', PAYLOAD_SECRET: 'x'.repeat(48), BANKING_LIVE: 'true', RESEND_API_KEY: 're_x', EMAIL_FROM: 'bank@example.com', BACKUP_DIR: '/data/backups', BACKUP_ENCRYPTION_KEY: 'a'.repeat(64), RAILWAY_REPLICA_REGION: 'af-south-1', NEXT_PUBLIC_ZA_PHONE: '+27 10 000 0000', NEXT_PUBLIC_ZA_ADDRESS: 'Sandton' },
  database: { file: '/data/manshya.db', remote: false, journalMode: 'wal', bytes: 1048576 },
  reconciliation: { ok: true, failed: [] },
  staff: { total: 5, withoutMfa: 0, superAdmins: 2 },
  backup: { at: '2026-12-19T18:00:00Z', books: true, encrypted: true },
  fx: [{ pair: 'ZMW → ZAR', ageHours: 2 }, { pair: 'ZAR → ZMW', ageHours: 3 }],
  overdueReconciliations: [], openCriticalIncidents: 0, request: { realIp: true, forwardedFor: true }, now,
}
const byId = checks => Object.fromEntries(checks.map(c => [c.id, c]))

test('a fully set-up bank has no blockers; the off-site copy stays a warning the app cannot clear', () => {
  const c = byId(r.readinessChecks(good))
  const blockers = Object.values(c).filter(x => x.status === 'fail').map(x => x.id)
  assert.deepEqual(blockers, [])
  assert.equal(c['backup-offsite'].status, 'warn')
  assert.equal(c.region.status, 'pass')
})

test('launch blockers are reported as blockers, with no secret values in the text', () => {
  const bad = { ...good, env: { NODE_ENV: 'development', PAYLOAD_SECRET: 'tiny-pw', OTP_VERIFICATION: 'off', ADMIN_PASSWORD: 'Sup3r-secret-value', RAILWAY_REPLICA_REGION: 'europe-west4-drams3a' }, database: { file: '/tmp/x.db', remote: false, journalMode: 'delete', bytes: 1 }, reconciliation: { ok: false, failed: ['Trial balance balances (ZMW)'] }, staff: { total: 3, withoutMfa: 2, superAdmins: 1 }, backup: null }
  const checks = r.readinessChecks(bad), c = byId(checks)
  for (const id of ['node-env', 'secret', 'database', 'region', 'reconciliation', 'otp', 'backup-config', 'backup-recent']) assert.equal(c[id].status, 'fail', id)
  for (const id of ['wal', 'staff-mfa', 'super-admins', 'admin-password']) assert.equal(c[id].status, 'warn', id)
  assert.match(c.region.detail, /no African region/)
  const text = JSON.stringify(checks)
  assert.ok(!text.includes('Sup3r-secret-value') && !text.includes('tiny-pw'), 'no secret value is shown')
})

test('a stale backup, a failed books audit, stale rates and overdue reconciliations are flagged', () => {
  const c = byId(r.readinessChecks({ ...good, backup: { at: '2026-12-18T00:00:00Z', books: true, encrypted: true }, fx: [{ pair: 'ZMW → ZAR', ageHours: 30 }, { pair: 'ZAR → ZMW', ageHours: null }], overdueReconciliations: ['2400 ZMW'] }))
  assert.equal(c['backup-recent'].status, 'fail')
  assert.equal(c['fx-rates'].status, 'warn'); assert.match(c['fx-rates'].detail, /ZMW → ZAR, ZAR → ZMW/)
  assert.equal(c.settlement.status, 'warn')
  assert.equal(byId(r.readinessChecks({ ...good, backup: { ...good.backup, books: false } }))['backup-recent'].status, 'warn')
  assert.equal(byId(r.readinessChecks({ ...good, database: { ...good.database, remote: true, file: null } })).database.status, 'fail')
})

test('integrations are labelled live, sandbox, waiting on a provider or off', () => {
  const s = Object.fromEntries(r.integrations({ NODE_ENV: 'production', CARD_NETWORK: 'iso8583-sandbox', CARD_PROCESSOR: 'mastercard-processing-sandbox', RESEND_API_KEY: 'x', EMAIL_FROM: 'y' }).map(i => [i.id, i]))
  assert.equal(s['payment-gateway'].status, 'pending-external')
  assert.equal(s['card-network'].status, 'sandbox'); assert.match(s['card-network'].detail, /refused in production/)
  assert.equal(s['card-processor'].status, 'sandbox')
  assert.equal(s.email.status, 'live')
  assert.equal(s.sms.status, 'off')
})
