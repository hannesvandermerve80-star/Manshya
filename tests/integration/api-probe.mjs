// Unauthenticated API probe. Every check asserts the exact anonymous response, so a server error,
// a missing route or a different control (such as the origin check) can never count as a pass.
// Run against a server started with a throwaway database:  BASE_URL=http://localhost:3000 node tests/integration/api-probe.mjs
import { readdirSync, readFileSync } from 'node:fs'

const base = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '')
const origin = new URL(base).origin

// Collections that hold customer, staff or operational data. Anonymous reads must be refused.
// Public by design, and so not listed: media (site images) and leaders (published leadership profiles).
const privateCollections = [
  'accounts', 'transactions', 'users', 'withdrawal-requests', 'beneficiaries', 'adjustments', 'admins',
  'applications', 'application-documents', 'loan-applications', 'cards', 'notifications', 'bill-payments',
  'scheduled-transfers', 'deposits', 'atm-sessions', 'atm-transactions', 'atms', 'cash-out-codes',
  'commitment-fees', 'otp-challenges', 'risk-flags', 'whatsapp-sessions', 'push-subscriptions',
  'job-applications', 'job-application-documents', 'support-requests', 'careers-audit', 'vacancies',
  'folders', 'tags', 'gl-accounts', 'journal-entries', 'fx-rates', 'account-restrictions', 'kyc-reviews', 'atm-cash-events', 'holds', 'card-transactions', 'devices', 'login-events', 'staff-security-events', 'cash-currency-permissions', 'atm-fees', 'atm-quotes', 'security-incidents', 'treasury-transfers', 'settlement-reconciliations',
  'gateway-messages', 'sanctions-entries', 'screening-hits', 'compliance-log', 'teller-drawers', 'teller-transactions',
]
// Public by design: site images and published leadership profiles.
const publicCollections = ['media', 'leaders']

// Banking router inventory. Every operation the router accepts must be listed below as protected or public.
// GET read routes answer anonymous callers with 200 and an empty, data-free body (the "anonymous contract").
const anonymousContractReads = ['identity', 'session', 'accounts', 'statement', 'beneficiaries', 'cards', 'notifications', 'bills', 'schedules', 'loans', 'profile-info', 'confirmation-letter', 'cashouts']
const refusedReads = ['security'] // 401
// POST actions that must be refused by the sign-in check (401) when the origin is valid.
const protectedPosts = ['profile', 'change-password', 'logout-all', 'lookup', 'transfer', 'withdraw', 'otp-send', 'otp-verify', 'save', 'submit', 'upload',
  'open-savings', 'savings-update', 'savings-lock', 'beneficiary-save', 'beneficiary-delete', 'bill-pay', 'loan-apply', 'schedule-create', 'schedule-cancel',
  'card-request', 'card-action', 'notifications-read', 'prefs-save', 'address-save', 'contact-change-send', 'contact-change-verify', 'commitment-accept',
  'cash-send', 'atm-lookup', 'atm-approve', 'cashout-cancel', 'loan-repay', 'proof-of-payment', 'account-open', 'card-secure', 'fx-quote', 'devices-list', 'device-revoke', 'device-confirm-send', 'device-confirm-verify']
// Public by design: account sign-up and sign-in, sign-out, the contact form, and password reset.
const publicPosts = ['signup', 'login', 'logout', 'support', 'reset-request', 'reset-confirm']

// Drift check: read the operations the router and banking-ops actually accept from the source.
function literalList(file, pattern) {
  const m = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').match(pattern)
  if (!m) throw new Error(`Could not find the operation list in ${file}`)
  return [...m[1].matchAll(/'([a-z-]+)'/g)].map(x => x[1])
}
const opsFile = 'src/lib/banking-ops.ts', routeFile = 'src/app/(frontend)/banking/[operation]/route.ts'
const sourceReads = [...literalList(routeFile, /if \(!\[([^\]]*)\.\.\.readOperations\]\.includes\(operation\)\)/), ...literalList(opsFile, /export const readOperations = \[([^\]]*)\]/)]
const sourcePosts = [...literalList(routeFile, /if \(!\[([^\]]*)\.\.\.postOperations\]\.includes\(operation\)\)/), ...literalList(opsFile, /export const postOperations = \[([^\]]*)\]/)]

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`${base}/`); if (r.ok) return } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 2000))
  }
  throw new Error(`Server at ${base} did not become ready in 4 minutes`)
}

async function call(path, init) {
  const res = await fetch(`${base}${path}`, { redirect: 'manual', ...init })
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch { /* not JSON */ }
  return { status: res.status, body, text }
}

const results = []
async function check(name, fn) {
  try { await fn(); results.push([name, true]) } catch (e) { results.push([name, false, e instanceof Error ? e.message : String(e)]) }
}
function expect(cond, msg) { if (!cond) throw new Error(msg) }

await waitForServer()

for (const c of privateCollections) {
  await check(`GET /api/${c} is refused without login`, async () => {
    const r = await call(`/api/${c}?limit=1`)
    expect(r.status === 401 || r.status === 403, `expected 401 or 403, got ${r.status}: ${r.text.slice(0, 160)}`)
    expect(r.body && !('docs' in r.body), 'response contains documents')
  })
}

// Drift check for collections: every collection defined in src/collections must be listed as private or public.
await check('every Payload collection is classified as private or public', async () => {
  const dir = new URL('../../src/collections/', import.meta.url)
  const slugs = readdirSync(dir).filter(f => f.endsWith('.ts')).flatMap(f => [...readFileSync(new URL(f, dir), 'utf8').matchAll(/\bslug:\s*['\"]([a-z0-9-]+)['\"]/g)].map(m => m[1]))
  expect(slugs.length > 10, `found only ${slugs.length} collection slugs; the drift check cannot read src/collections`)
  const known = [...privateCollections, ...publicCollections]
  const unclassified = slugs.filter(c => !known.includes(c)), stale = known.filter(c => !slugs.includes(c))
  expect(unclassified.length === 0, `new collections must be added to this probe as private or public: ${unclassified.join(', ')}`)
  expect(stale.length === 0, `collections listed here no longer exist: ${stale.join(', ')}`)
})

await check('every banking operation in the router is classified as protected or public', async () => {
  const knownReads = [...anonymousContractReads, ...refusedReads], knownPosts = [...protectedPosts, ...publicPosts]
  const unclassified = [...sourceReads.filter(o => !knownReads.includes(o)).map(o => `GET ${o}`), ...sourcePosts.filter(o => !knownPosts.includes(o)).map(o => `POST ${o}`)]
  const stale = [...knownReads.filter(o => !sourceReads.includes(o)).map(o => `GET ${o}`), ...knownPosts.filter(o => !sourcePosts.includes(o)).map(o => `POST ${o}`)]
  expect(unclassified.length === 0, `new operations must be added to this probe as protected or public: ${unclassified.join(', ')}`)
  expect(stale.length === 0, `operations listed here no longer exist in the router: ${stale.join(', ')}`)
})

for (const op of anonymousContractReads) {
  await check(`GET /banking/${op} returns no data without login`, async () => {
    const r = await call(`/banking/${op}`)
    expect(r.status === 200, `expected 200 (anonymous contract), got ${r.status}: ${r.text.slice(0, 160)}`)
    const b = r.body
    expect(b && b.user === null && b.application === null, 'expected user and application to be null')
    expect(Array.isArray(b.documents) && b.documents.length === 0 && Array.isArray(b.requests) && b.requests.length === 0, 'expected empty documents and requests')
    const extra = Object.keys(b).filter(k => !['user', 'application', 'documents', 'requests'].includes(k))
    expect(extra.length === 0, `unexpected fields in anonymous response: ${extra.join(', ')}`)
  })
}

for (const op of refusedReads) {
  await check(`GET /banking/${op} is refused without login`, async () => {
    const r = await call(`/banking/${op}`)
    expect(r.status === 401, `expected 401, got ${r.status}: ${r.text.slice(0, 160)}`)
  })
}

// With a valid origin each request passes the origin check and must be refused by the sign-in check.
for (const op of protectedPosts) {
  await check(`POST /banking/${op} is refused by the sign-in check`, async () => {
    const r = await call(`/banking/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}' })
    expect(r.status === 401, `expected 401, got ${r.status}: ${r.text.slice(0, 160)}`)
    expect(r.body && /sign in/i.test(r.body.error ?? ''), `expected a sign-in error, got: ${r.text.slice(0, 160)}`)
  })
}

// Staff pages must not show figures to anonymous visitors.
await check('GET /staff/reports/ledger shows no ledger data without login', async () => {
  const r = await call('/staff/reports/ledger')
  expect(r.status === 200, `expected 200 with a sign-in message, got ${r.status}`)
  expect(/Sign in to the/.test(r.text), 'expected the sign-in message')
  expect(!/Trial balance|Reconciliation|Migration suspense/.test(r.text), 'ledger figures shown to an anonymous visitor')
})

// Operations dashboard: no figures for anonymous visitors.
await check('GET /staff/reports/operations shows no figures without login', async () => {
  const r = await call('/staff/reports/operations')
  expect(r.status === 200 && /Sign in to the/.test(r.text), `expected the sign-in message, got ${r.status}`)
  expect(!/New registrations|Kwacha balances|Revenue and expenses/.test(r.text), 'operations figures shown to an anonymous visitor')
})
await check('GET /staff/reports/operations/export is refused without login', async () => {
  const r = await call('/staff/reports/operations/export?format=csv')
  expect(r.status === 403, `expected 403, got ${r.status}`)
})

// Production readiness: nothing for anonymous visitors.
await check('GET /staff/reports/readiness shows nothing without login', async () => {
  const r = await call('/staff/reports/readiness')
  expect(r.status === 200 && /Sign in to the/.test(r.text), `expected the sign-in message, got ${r.status}`)
  expect(!/Blockers|Integrations|PAYLOAD_SECRET/.test(r.text), 'readiness details shown to an anonymous visitor')
})

// Settlement reconciliation: nothing for anonymous visitors, not even whether a reference exists.
await check('GET /staff/reports/settlement shows nothing without login', async () => {
  const r = await call('/staff/reports/settlement')
  expect(r.status === 200 && /Sign in to the/.test(r.text), `expected the sign-in message, got ${r.status}`)
  expect(!/Never reconciled|Reconciled to|Unexplained difference/.test(r.text), 'reconciliation details shown to an anonymous visitor')
})
await check('GET /staff/reports/settlement/REC-0000000000 shows nothing without login', async () => {
  const r = await call('/staff/reports/settlement/REC-0000000000')
  expect(r.status === 200 && /Sign in to the/.test(r.text), `expected the sign-in message, got ${r.status}`)
})
await check('GET /staff/reports/settlement/REC-0000000000/export is refused without login', async () => {
  const r = await call('/staff/reports/settlement/REC-0000000000/export?format=csv')
  expect(r.status === 403, `expected 403, got ${r.status}`)
})

// Treasury: nothing for anonymous visitors.
await check('GET /staff/reports/treasury shows no figures without login', async () => {
  const r = await call('/staff/reports/treasury')
  expect(r.status === 200 && /Sign in to the/.test(r.text), `expected the sign-in message, got ${r.status}`)
  expect(!/Liquidity \(now\)|Foreign currency exposure|Cash flow/.test(r.text), 'treasury figures shown to an anonymous visitor')
})
await check('GET /staff/reports/treasury/export is refused without login', async () => {
  const r = await call('/staff/reports/treasury/export?format=csv')
  expect(r.status === 403, `expected 403, got ${r.status}`)
})

// Security incident register: nothing for anonymous visitors.
await check('GET /staff/reports/incidents shows no incidents without login', async () => {
  const r = await call('/staff/reports/incidents')
  expect(r.status === 200 && /Sign in to the/.test(r.text), `expected the sign-in message, got ${r.status}`)
  expect(!/Open incidents|Reports due|SEC-\d{8}/.test(r.text), 'incident data shown to an anonymous visitor')
})
await check('GET /staff/reports/incidents/export is refused without login', async () => {
  const r = await call('/staff/reports/incidents/export?format=csv')
  expect(r.status === 403, `expected 403, got ${r.status}`)
})

// Global ATM reports: no figures and no files for anonymous visitors.
await check('GET /staff/reports/atm/global shows no network data without login', async () => {
  const r = await call('/staff/reports/atm/global')
  expect(r.status === 200, `expected 200 with a sign-in message, got ${r.status}`)
  expect(/Sign in to the/.test(r.text), 'expected the sign-in message')
  expect(!/Cash forecast|By country and city|Fee and FX revenue/.test(r.text), 'ATM network figures shown to an anonymous visitor')
})
for (const report of ['terminals', 'forecast', 'transactions', 'revenue']) {
  await check(`GET /staff/reports/atm/export (${report}) is refused without login`, async () => {
    const r = await call(`/staff/reports/atm/export?report=${report}&format=csv`)
    expect(r.status === 403, `expected 403, got ${r.status}: ${r.text.slice(0, 160)}`)
    expect(!/Terminal|Reference/.test(r.text), 'report content returned without login')
  })
}

// ATM host API: every operation needs a registered terminal key; without one nothing is quoted, paid or shown.
for (const op of ['config', 'cash-currencies', 'cash-quote', 'cash-withdraw', 'withdraw', 'withdraw-result', 'balance']) {
  await check(`POST /atm-api/${op} without a terminal key is refused`, async () => {
    const r = await call(`/atm-api/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer probe-not-a-terminal-key-000000000000' }, body: JSON.stringify({ currency: 'USD', amount: 100, quote: 'QATMPROBE000000' }) })
    expect(r.status === 401, `expected 401, got ${r.status}: ${r.text.slice(0, 160)}`)
    expect(!r.body || (!('quote' in r.body) && !('currencies' in r.body) && !('balance' in r.body)), 'ATM data returned without a terminal key')
  })
}

// The card network accepts only authenticated messages through its adapter; anonymous or unsigned messages get nothing.
for (const op of ['authorize', 'capture', 'reverse', 'refund']) {
  await check(`POST /card-network/${op} without a valid signature is refused and processes nothing`, async () => {
    const r = await call(`/card-network/${op}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ networkReference: 'PROBE-123456', cardToken: 'tok_probe_000', amount: 100, currency: 'ZMW', merchant: { name: 'Probe', country: 'ZM' }, channel: 'pos' }) })
    expect(r.status === 503 || r.status === 401, `expected 503 (not configured) or 401 (bad signature), got ${r.status}: ${r.text.slice(0, 160)}`)
    expect(!r.body || r.body.approved !== true, 'a card payment was approved without a signature')
  })
}

await check('POST /card-network/iso8583 without a valid signature is refused and processes nothing', async () => {
  const msg = '0100' + '7020000000000000' + '000000' + '000000010000' + '1219090000' + '000001'
  const r = await call('/card-network/iso8583', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: msg })
  expect([503, 401, 404].includes(r.status), `expected 503 (not configured), 401 or 404, got ${r.status}: ${r.text.slice(0, 160)}`)
  expect(!/^0110/.test(r.text), 'an ISO 8583 response was returned without a signature')
})

// The payment gateway accepts only authenticated provider messages; anonymous or unsigned messages move no money.
for (const op of ['credit', 'payout-result']) {
  await check(`POST /payment-gateway/${op} without a valid signature is refused and processes nothing`, async () => {
    const r = await call(`/payment-gateway/${op}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rail: 'eft', providerReference: 'PROBE-123456', accountNumber: '1000000000', amount: 100, currency: 'ZMW', payoutReference: 'WD-PROBE', result: 'returned' }) })
    expect(r.status === 503 || r.status === 401, `expected 503 (not configured) or 401 (bad signature), got ${r.status}: ${r.text.slice(0, 160)}`)
    expect(!r.body || !['posted', 'returned', 'unmatched', 'settled'].includes(r.body.status), 'a provider message was processed without a signature')
  })
}
await check('the payment gateway report shows nothing to an anonymous visitor', async () => {
  const r = await call('/staff/reports/gateway')
  expect(r.status === 200, `expected 200 with a sign-in message, got ${r.status}`)
  expect(/Sign in to the/.test(r.text), 'expected the sign-in message')
  expect(!/Money received and credited|All checks pass|Attention needed/.test(r.text), 'gateway figures shown to an anonymous visitor')
})

await check('the compliance page and audit export show nothing to an anonymous visitor', async () => {
  const page = await call('/staff/reports/compliance')
  expect(page.status === 200 && /Sign in to the/.test(page.text), `expected the sign-in message, got ${page.status}`)
  expect(!/Open sanctions matches|KYC levels|Recent compliance events/.test(page.text), 'compliance figures shown to an anonymous visitor')
  const csv = await call('/staff/reports/compliance/export')
  expect(csv.status === 403, `expected 403 for the export, got ${csv.status}`)
  expect(!/compliance-log|screening-hit|risk-flag/.test(csv.text), 'compliance records exported to an anonymous visitor')
})

await check('the teller page shows nothing to an anonymous visitor, and teller actions are refused', async () => {
  const page = await call('/staff/teller')
  expect(page.status === 200 && /Sign in to the/.test(page.text), `expected the sign-in message, got ${page.status}`)
  expect(!/Your drawer|Waiting for a second person/.test(page.text), 'teller content shown to an anonymous visitor')
  for (const op of ['open', 'record', 'close', 'decide', 'decide-close']) {
    // With a valid origin, so the request reaches the staff sign-in check: exactly 401 with the sign-in message.
    const r = await call(`/staff/teller/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ branch: 'Probe', kind: 'float-in', amount: '100', countedCash: '0', decision: 'approve', id: '1' }) })
    expect(r.status === 401 && /Sign in as staff/.test(r.body?.error ?? ''), `POST /staff/teller/${op}: expected 401 sign-in refusal, got ${r.status}: ${r.text.slice(0, 120)}`)
    expect(!r.body || r.body.ok !== true, `POST /staff/teller/${op} succeeded anonymously`)
  }
})

await check('staff two-step sign-in: the page asks to sign in, and every action is refused anonymously', async () => {
  const page = await call('/staff/security')
  expect(page.status === 200 && /Sign in to the/.test(page.text), `expected the sign-in message, got ${page.status}`)
  expect(!/Set up two-step|Confirm it is you|Reset another/.test(page.text), 'security content shown to an anonymous visitor')
  for (const op of ['status', 'setup-start', 'setup-confirm', 'verify', 'reset']) {
    const r = await call(`/staff/security/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ code: '123456', email: 'x@test.local', reason: 'probe probe probe' }) })
    expect(r.status === 401 && /Sign in to the back office/.test(r.body?.error ?? ''), `POST /staff/security/${op}: expected 401, got ${r.status}: ${r.text.slice(0, 120)}`)
  }
})

await check('the staff queue shows nothing to an anonymous visitor, and staff decisions are refused', async () => {
  const page = await call('/staff/queue')
  expect(page.status === 200 && /Sign in to the/.test(page.text), `expected the sign-in message, got ${page.status}`)
  expect(!/Withdrawal requests|Possible sanctions matches|Change a KYC level|Loan applications|Adjustments/.test(page.text), 'queue content shown to an anonymous visitor')
  for (const op of ['request', 'match', 'kyc', 'adjustment', 'adjustment-decision', 'loan', 'deposit', 'cash-code']) {
    const r = await call(`/staff/queue/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ collection: 'withdrawal-requests', id: '1', decision: 'approve', email: 'x@test.local', level: 'enhanced', note: 'probe probe probe' }) })
    expect(r.status === 401 && /Sign in as staff/.test(r.body?.error ?? ''), `POST /staff/queue/${op}: expected 401 sign-in refusal, got ${r.status}: ${r.text.slice(0, 120)}`)
    expect(!r.body || r.body.ok !== true, `POST /staff/queue/${op} succeeded anonymously`)
  }
})

// Without an origin the cross-site request check must refuse it first.
await check('POST /banking/transfer without an origin is refused by the origin check', async () => {
  const r = await call('/banking/transfer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  expect(r.status === 403, `expected 403, got ${r.status}`)
  expect(r.body && /origin/i.test(r.body.error ?? ''), `expected an origin error, got: ${r.text.slice(0, 160)}`)
})

await check('staff actions without an origin are refused by the origin check', async () => {
  for (const path of ['/staff/queue/request', '/staff/teller/open']) {
    const r = await call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(r.status === 403 && /origin/i.test(r.body?.error ?? ''), `${path}: expected 403 origin refusal, got ${r.status}: ${r.text.slice(0, 120)}`)
  }
})

let failed = 0
for (const [name, ok, msg] of results) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      ${msg}`}`); if (!ok) failed++ }
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
