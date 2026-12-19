/**
 * Ledger load test: many customers posting at once through the real ledger (the same post() as production, under the
 * ledger lock, one database transaction per posting), on a throwaway database. Measures postings per second and
 * latency, then proves nothing was lost or doubled: money is conserved, every balance equals its transactions, and the
 * independent SQL audit passes. See docs/performance.md.
 *
 *   NODE_ENV=production BANKING_LIVE=true DATABASE_URL=file:/tmp/load.db PAYLOAD_SECRET=… pnpm payload migrate
 *   LOAD_CUSTOMERS=100 LOAD_OPERATIONS=3000 LOAD_CONCURRENCY=25 NODE_ENV=production BANKING_LIVE=true DATABASE_URL=file:/tmp/load.db PAYLOAD_SECRET=… \
 *     pnpm payload run tests/integration/ledger-load.run.ts
 *
 * Each operation is one of: a transfer between a customer's own Everyday and Savings accounts (both directions), a
 * retried transfer with the same idempotency key (must not move money twice), a bank-transfer deposit, or a
 * withdrawal. Refusals for lack of funds are expected and counted, never errors.
 */
import { getPayload } from 'payload'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import config from '../../src/payload.config'
import { luhnCheckDigit } from '../../src/lib/money'
import { postDeposit, postTransfer, postWithdrawal } from '../../src/lib/ledger'
import { reconcile } from '../../src/lib/gl'

const db = String(process.env.DATABASE_URL ?? '')
if (!/^file:\/tmp\//.test(db)) throw new Error('Run the ledger load test only on a throwaway database under /tmp.')
if (process.env.BANKING_LIVE !== 'true') throw new Error('Set BANKING_LIVE=true.')
const N = Number(process.env.LOAD_CUSTOMERS || 50), OPS = Number(process.env.LOAD_OPERATIONS || 1000), C = Number(process.env.LOAD_CONCURRENCY || 20)
// Lift the per-customer daily limits for the test: the load is synthetic, the limits are tested elsewhere.
for (const k of ['TRANSFER_DAILY_LIMIT_ZMW', 'KYC_STANDARD_DAILY_ZMW']) process.env[k] = process.env[k] || '100000000'

const payload = await getPayload({ config })
const run = Date.now().toString().slice(-6)
const number = (n: number) => { const b = `10${run}${String(n).padStart(3, '0')}`.slice(0, 11); return `${b}${luhnCheckDigit(b)}` }
const customers: { id: number; every: { id: number; accountNumber: string }; save: { id: number; accountNumber: string } }[] = []
const tSetup = Date.now()
for (let i = 0; i < N; i++) {
  const u = await payload.create({ collection: 'users', overrideAccess: true, data: { email: `load-${i}-${run}@load.local`, password: 'Load-pass-123456!', name: `Load ${i}` } as never })
  const mk = (k: number, type: string) => payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: number(i * 2 + k), owner: u.id, status: 'active', type, currency: 'ZMW' } as never })
  const every = await mk(0, 'Everyday'), save = await mk(1, 'Savings')
  await postDeposit(payload, undefined, { accountId: every.id, amount: 1_000_000, method: 'bank-transfer', externalReference: `LOAD-OPEN-${run}-${i}` })
  customers.push({ id: u.id as number, every: every as never, save: save as never })
}
const setupMs = Date.now() - tSetup
let deposited = N * 1_000_000, withdrawn = 0
const counts: Record<string, number> = { transfer: 0, retry: 0, deposit: 0, withdrawal: 0, refused: 0, errors: 0 }
const errorSamples: string[] = []
const refusedWhy: Record<string, number> = {}
const latencies: number[] = []
let next = 0
const rnd = (n: number) => randomInt(n)
async function worker() {
  for (let k = next++; k < OPS; k = next++) {
    const c = customers[rnd(N)], roll = rnd(100), amount = 100 + rnd(50_000), t = performance.now()
    try {
      if (roll < 60) {
        const [from, to] = rnd(2) ? [c.every, c.save] : [c.save, c.every]
        const key = `load-${run}-${k}`
        await postTransfer(payload, { fromAccountNumber: from.accountNumber, toAccountNumber: to.accountNumber, amount, narrative: 'Load test', idempotencyKey: key, ownerId: c.id })
        counts.transfer++
        if (roll < 10) { const again = await postTransfer(payload, { fromAccountNumber: from.accountNumber, toAccountNumber: to.accountNumber, amount, narrative: 'Load test', idempotencyKey: key, ownerId: c.id }); assert.equal(again.repeated, true); counts.retry++ }
      } else if (roll < 80) {
        await postDeposit(payload, undefined, { accountId: c.every.id, amount, method: 'bank-transfer', externalReference: `LOAD-${run}-${k}` })
        deposited += amount; counts.deposit++
      } else {
        await postWithdrawal(payload, undefined, { accountId: c.every.id, amount, reference: `LOADW-${run}-${k}`, payout: 'bank-account' })
        withdrawn += amount; counts.withdrawal++
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e)
      if (/not enough|insufficient|available balance|limit|more than|too many|wait/i.test(m)) { counts.refused++; const why = m.slice(0, 60); refusedWhy[why] = (refusedWhy[why] ?? 0) + 1 }
      else { counts.errors++; if (errorSamples.length < 5) errorSamples.push(m) }
    }
    latencies.push(performance.now() - t)
  }
}
const t0 = performance.now()
await Promise.all(Array.from({ length: C }, worker))
const seconds = (performance.now() - t0) / 1000
latencies.sort((a, b) => a - b)
const pct = (p: number) => Math.round(latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] * 10) / 10

// Correctness under load.
const accounts = await payload.find({ collection: 'accounts', overrideAccess: true, depth: 0, limit: 0, pagination: false, where: { accountNumber: { like: `10${run}` } } })
const total = accounts.docs.reduce((s, a) => s + (a.balance ?? 0), 0)
assert.equal(total, deposited - withdrawn, 'money is conserved: balances equal deposits minus withdrawals')
assert.deepEqual(counts.errors, 0, `unexpected errors: ${errorSamples.join(' | ')}`)
const rec = await reconcile(payload)
assert.deepEqual(rec.checks.filter(c => !c.ok).map(c => c.name), [])
const audit = execFileSync(process.execPath, ['--no-warnings', 'scripts/verify-books.mjs', db.replace(/^file:/, '')], { encoding: 'utf8' })
assert.match(audit, /BOOKS OK/)
const result = { customers: N, operations: OPS, concurrency: C, setupSeconds: Math.round(setupMs / 100) / 10, seconds: Math.round(seconds * 10) / 10, perSecond: Math.round((OPS / seconds) * 10) / 10, ms: { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: Math.round(latencies.at(-1)!) }, counts, refusedWhy, conserved: true, books: 'OK' }
console.log(`LEDGER LOAD ${JSON.stringify(result)}`)
process.exit(0)
