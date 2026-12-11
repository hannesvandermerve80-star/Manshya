// Unauthenticated API probe. Every check asserts the exact anonymous response, so a server error,
// a missing route or a different control (such as the origin check) can never count as a pass.
// Run against a server started with a throwaway database:  BASE_URL=http://localhost:3000 node tests/integration/api-probe.mjs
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
]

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

// Read routes answer anonymous callers with 200 and an empty, data-free body.
for (const op of ['accounts', 'statement']) {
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

await check('GET /banking/security is refused without login', async () => {
  const r = await call('/banking/security')
  expect(r.status === 401, `expected 401, got ${r.status}`)
})

// With a valid origin the request passes the origin check and must be refused by the sign-in check.
await check('POST /banking/transfer is refused by the sign-in check', async () => {
  const r = await call('/banking/transfer', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ to: '1000000000', amount: '10' }) })
  expect(r.status === 401, `expected 401, got ${r.status}: ${r.text.slice(0, 160)}`)
  expect(r.body && /sign in/i.test(r.body.error ?? ''), `expected a sign-in error, got: ${r.text.slice(0, 160)}`)
})

// Without an origin the cross-site request check must refuse it first.
await check('POST /banking/transfer without an origin is refused by the origin check', async () => {
  const r = await call('/banking/transfer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  expect(r.status === 403, `expected 403, got ${r.status}`)
  expect(r.body && /origin/i.test(r.body.error ?? ''), `expected an origin error, got: ${r.text.slice(0, 160)}`)
})

let failed = 0
for (const [name, ok, msg] of results) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      ${msg}`}`); if (!ok) failed++ }
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
