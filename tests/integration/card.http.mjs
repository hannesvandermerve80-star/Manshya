// End-to-end check of /card-network/* with the sandbox simulator adapter, against a local server started with
// CARD_NETWORK=mock, CARD_NETWORK_WEBHOOK_SECRET and BANKING_LIVE=true on a throwaway database seeded by
// seed-card.run.ts. Usage: BASE=http://localhost:3300 CARD_NETWORK_WEBHOOK_SECRET=... node tests/integration/card.http.mjs
import { createHmac, randomUUID } from 'node:crypto'
const base = process.env.BASE ?? 'http://localhost:3000'
const secret = process.env.CARD_NETWORK_WEBHOOK_SECRET ?? ''
if (secret.length < 32) { console.error('Set CARD_NETWORK_WEBHOOK_SECRET (32+ characters), the same as the server.'); process.exit(2) }
let passed = 0, failed = 0
const check = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`) } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`) } }
const expect = (ok, msg) => { if (!ok) throw new Error(msg) }
async function send(op, body, { key = secret, ts = Math.floor(Date.now() / 1000), tamper = false, signedFor = op } = {}) {
  const raw = JSON.stringify(body)
  const sig = createHmac('sha256', key).update(`${ts}.${signedFor}.${raw}`).digest('hex')
  const res = await fetch(`${base}/card-network/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-card-timestamp': String(ts), 'x-card-signature': sig }, body: tamper ? raw.replace('1000', '9000') : raw })
  return { status: res.status, body: await res.json().catch(() => null) }
}
const ref = () => `SIM-${randomUUID()}`
const purchase = (amount, extra = {}) => ({ networkReference: ref(), cardToken: 'tok_sim_cardholder_01', amount, currency: 'ZMW', merchant: { name: 'Simulated Merchant', category: '5411', country: 'ZM' }, channel: 'pos', ...extra })

// The customer app must not accept a cash code or bill payment request against funds held for card payments.
let cookie = ''
const app = async (op, body) => {
  const res = await fetch(`${base}/banking/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie }, body: JSON.stringify(body) })
  const set = res.headers.get('set-cookie'); if (set) cookie = set.split(/,(?=\s*[a-zA-Z0-9_-]+=)/).map(c => c.split(';')[0]).join('; ')
  return { status: res.status, body: await res.json().catch(() => null) }
}
await check('cash codes and bill payments are refused against held funds, and a bill payment reserves its own amount', async () => {
  const login = await app('login', { email: 'card-sim@test.local', password: 'Test-pass-123456!' })
  expect(login.status === 200, `login: ${JSON.stringify(login)}`)
  const hold = purchase(30_000)
  expect((await send('authorize', hold)).body.approved === true, 'hold not placed')
  const base_ = { password: 'Test-pass-123456!', accountNumber: '10990000019' }
  const bill = { category: 'electricity', biller: 'ZESCO', customerReference: 'METER-001' }
  // K1,000 balance, K300 held for the card: K700 available.
  expect((await app('bill-pay', { ...base_, ...bill, amount: '800' })).status === 409, 'bill payment K800 with K700 available was accepted')
  const paid = await app('bill-pay', { ...base_, ...bill, amount: '100' })
  expect(paid.status === 200, `bill payment K100: ${JSON.stringify(paid)}`)
  // The bill payment reserved its K100 (Phase 8a): K600 is left for a cash code.
  // Cash Send: the withdrawal PIN for the collector, the App PIN to authorise, a request key against repeats.
  const cash = amount => app('cash-send', { accountNumber: base_.accountNumber, amount, withdrawalPin: '4826', appPin: '482913', requestKey: randomUUID() })
  const over = await cash('700')
  expect(over.status === 409, `Cash Send K700 with K600 available: ${JSON.stringify(over)}`)
  const ok = await cash('600')
  expect(ok.status === 200 && /^\d{10}$/.test(ok.body?.code ?? ''), `Cash Send K600: ${JSON.stringify(ok)}`)
  // Cancelling the Cash Send releases its K600 again (the later checks need the funds).
  const list = await (await fetch(`${base}/banking/cashouts`, { headers: { cookie } })).json()
  const sent = list.codes.find(c => c.reference === ok.body.reference)
  expect((await app('cashout-cancel', { id: sent.id })).status === 200, 'Cash Send could not be cancelled')
  expect((await send('reverse', { networkReference: hold.networkReference })).body.reversed === true, 'hold not released')
})
await check('a message signed with the wrong key, tampered with, or too old is refused', async () => {
  const m = purchase(1000)
  expect((await send('authorize', m, { key: 'x'.repeat(40) })).status === 401, 'wrong key accepted')
  expect((await send('authorize', m, { tamper: true })).status === 401, 'tampered body accepted')
  expect((await send('authorize', m, { ts: Math.floor(Date.now() / 1000) - 3600 })).status === 401, 'stale message accepted')
  expect((await send('capture', { networkReference: m.networkReference, amount: 1000 }, { signedFor: 'authorize' })).status === 401, 'a message signed for authorize was accepted as a capture')
})
await check('a streamed message is cut off as soon as it passes the size limit, before the upload ends', async () => {
  let keepOpen
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('x'.repeat(20_000))); keepOpen = c } })
  const started = Date.now()
  const res = await Promise.race([
    fetch(`${base}/card-network/authorize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half' }),
    new Promise((_, no) => setTimeout(() => no(new Error('no answer within 10 s while the upload was still open')), 10_000)),
  ])
  expect(res.status === 413, `expected 413, got ${res.status}`)
  expect(Date.now() - started < 10_000, 'answered only after the upload ended')
  try { keepOpen.close() } catch { /* the server already closed it */ }
})
await check('an oversized message is refused before it is read in full', async () => {
  const big = 'x'.repeat(20_000)
  const res = await fetch(`${base}/card-network/authorize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: big })
  expect(res.status === 413, `expected 413, got ${res.status}`)
})
await check('authorise, then capture less than authorised, then refund part', async () => {
  const m = purchase(25_000)
  const a = await send('authorize', m)
  expect(a.status === 200 && a.body.approved === true, `authorise: ${JSON.stringify(a)}`)
  const again = await send('authorize', m)
  expect(JSON.stringify(again.body) === JSON.stringify(a.body), 'a replayed authorisation gave a different answer')
  const c = await send('capture', { networkReference: m.networkReference, amount: 20_000 })
  expect(c.status === 200 && c.body.captured === true, `capture: ${JSON.stringify(c)}`)
  const r = await send('refund', { networkReference: ref(), originalReference: m.networkReference, amount: 5_000 })
  expect(r.status === 200 && r.body.refunded === true, `refund: ${JSON.stringify(r)}`)
  const over = await send('refund', { networkReference: ref(), originalReference: m.networkReference, amount: 15_001 })
  expect(over.status === 409, `over-refund: ${JSON.stringify(over)}`)
})
await check('authorise then reverse: the funds are released', async () => {
  const m = purchase(50_000)
  expect((await send('authorize', m)).body.approved === true, 'not approved')
  const v = await send('reverse', { networkReference: m.networkReference })
  expect(v.status === 200 && v.body.reversed === true, `reverse: ${JSON.stringify(v)}`)
})
await check('declines: more than available, a foreign merchant, an ATM, another currency, an unknown card', async () => {
  const codes = await Promise.all([
    send('authorize', purchase(95_000)), send('authorize', purchase(100, { merchant: { name: 'Abroad', country: 'GB' } })),
    send('authorize', purchase(100, { channel: 'atm' })), send('authorize', purchase(100, { currency: 'USD' })), send('authorize', purchase(100, { cardToken: 'tok_unknown_card' })),
  ])
  expect(JSON.stringify(codes.map(c => c.body.code)) === JSON.stringify(['insufficient_funds', 'international_disabled', 'atm_not_supported', 'currency_not_supported', 'unknown_card']), `codes: ${JSON.stringify(codes.map(c => c.body))}`)
})
await check('an invalid message is rejected before it reaches the ledger', async () => {
  const r = await send('authorize', { networkReference: 'x', cardToken: 'tok_sim_cardholder_01', amount: -5 })
  expect(r.status === 400 && r.body.approved === false && r.body.code === 'invalid_request', JSON.stringify(r))
})
console.log(`\n${passed}/${passed + failed} passed`)
process.exit(failed ? 1 : 0)
