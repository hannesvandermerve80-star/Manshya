// Drives the real ATM host API and the customer app API against a running server (see ATM-REPORT.md for the recipe).
const BASE = process.env.BASE || 'http://localhost:3100', KEY = 'atm-test-key-0123456789abcdef0123456789abcdef'
const results = []
const check = async (name, fn) => { try { await fn(); results.push([name, true]) } catch (e) { results.push([name, false, e.message]) } }
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`) }
const ok = (c, m) => { if (!c) throw new Error(m) }
const atm = async (op, body = {}, key = KEY) => { const r = await fetch(`${BASE}/atm-api/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json().catch(() => ({}))) } }
let cookie = ''
const app = async (op, body, method = 'POST') => { const r = await fetch(`${BASE}/banking/${op}`, { method, headers: { 'Content-Type': 'application/json', Origin: BASE, Cookie: cookie }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined }); const sc = r.headers.getSetCookie?.() ?? []; if (sc.length) cookie = sc.map(c => c.split(';')[0]).join('; '); return { status: r.status, ...(await r.json().catch(() => ({}))) } }
const PW = 'Test-pass-123456!'
const login = await app('login', { email: 'visual@test.local', password: PW }); ok(login.status === 200, `login ${login.status} ${JSON.stringify(login)}`)
const accounts = (await app('accounts', undefined, 'GET')).accounts
const everyday = accounts.find(a => a.type === 'Everyday'), savings = accounts.find(a => a.type === 'Savings')
async function startSession(accountNumber = everyday.accountNumber) {
  const q = await atm('qr-start'); const code = q.code
  const ap = await app('atm-approve', { code, accountNumber, password: PW }); if (ap.status !== 200) return { fail: ap }
  const s = await atm('qr-status', { code }); return { session: s.session, code, status: s }
}
const balance = async () => (await atm('balance', { session: S })).balance
let S
await check('a terminal with the wrong key is rejected', async () => eq((await atm('heartbeat', {}, 'x'.repeat(40))).status, 401))
await check('config shows the terminal, its cash and the limits', async () => { const c = await atm('config'); eq(c.terminal.terminalId, 'MAN-TEST1'); eq(c.cash['100'], 50); ok(c.limits.perWithdrawal > 0, 'limits') })
await check('the app shows which ATM a code belongs to before approving', async () => { const q = await atm('qr-start'); const l = await app('atm-lookup', { code: q.code }); eq(l.terminal.terminalId, 'MAN-TEST1'); ok(/Manda Hill/.test(l.terminal.address), l.terminal.address) })
await check('approval needs the right password', async () => { const q = await atm('qr-start'); const r = await app('atm-approve', { code: q.code, accountNumber: everyday.accountNumber, password: 'wrong-password-123' }); eq(r.status, 401); eq((await atm('qr-status', { code: q.code })).status, 'pending') })
await check('a savings plan cannot be used at an ATM', async () => { const q = await atm('qr-start'); eq((await app('atm-approve', { code: q.code, accountNumber: savings.accountNumber, password: PW })).status, 409) })
await check('approving in the app starts a session on the ATM, and a code cannot be approved twice', async () => {
  const r = await startSession(); ok(r.session, JSON.stringify(r)); S = r.session; eq(r.status.status, 'active')
  eq((await app('atm-approve', { code: r.code, accountNumber: everyday.accountNumber, password: PW })).status, 410)
  eq((await atm('qr-status', { code: r.code })).status, 'expired')
})
await check('a made-up session token is refused', async () => eq((await atm('balance', { session: 'a'.repeat(48) })).status, 401))
let start
await check('balance matches the account', async () => { start = await balance(); ok(start > 1_000_000, `balance ${start}`) })
await check('withdrawing K700 debits the ledger and returns notes that add up', async () => {
  const w = await atm('withdraw', { session: S, amount: '700' }); eq(w.status, 200, JSON.stringify(w))
  eq(w.notes['20'] * 20 + w.notes['50'] * 50 + w.notes['100'] * 100, 700); eq(await balance(), start - 70_000); globalThis.w1 = w
})
await check('if the machine fails to pay out, the money is put back and the notes return to the cassette', async () => {
  const before = (await atm('config')).cash
  const r = await atm('withdraw-result', { reference: globalThis.w1.reference, dispensed: false }); eq(r.reversed, true)
  eq(await balance(), start); eq((await atm('config')).cash['100'], before['100'] + globalThis.w1.notes['100'])
})
await check('a reported payout is final and cannot be reversed afterwards', async () => {
  const w = await atm('withdraw', { session: S, amount: '700' }); eq((await atm('withdraw-result', { reference: w.reference, dispensed: true })).ok, true)
  eq((await atm('withdraw-result', { reference: w.reference, dispensed: false })).status, 404); eq(await balance(), start - 70_000)
})
await check('amounts must be in K10 steps, above the minimum and below the per-withdrawal limit', async () => {
  eq((await atm('withdraw', { session: S, amount: '25' })).status, 400); eq((await atm('withdraw', { session: S, amount: '10' })).status, 400); eq((await atm('withdraw', { session: S, amount: '4000' })).status, 400)
})
await check('an amount the cassettes cannot make exactly is declined without touching the account', async () => { const b = await balance(); eq((await atm('withdraw', { session: S, amount: '30' })).status, 409); eq(await balance(), b) })
await check('the daily ATM limit is enforced across withdrawals', async () => {
  const a = await atm('withdraw', { session: S, amount: '3000' }); eq(a.status, 200, JSON.stringify(a)); await atm('withdraw-result', { reference: a.reference, dispensed: true })
  const b = await atm('withdraw', { session: S, amount: '2000' }); eq(b.status, 409, JSON.stringify(b)); ok(/limit/.test(b.error), b.error)
})
await check('mini statement lists the latest entries with running balances', async () => { const m = await atm('mini-statement', { session: S }); eq(m.entries.length, 5); ok(m.entries.some(e => /ATM/.test(e.text)), 'no ATM entry'); eq(m.balance, await balance()) })
await check('a deposit counts the notes and credits the account', async () => { const b = await balance(); const d = await atm('deposit', { session: S, notes: { 20: 5, 50: 2, 100: 1 } }); eq(d.status, 200, JSON.stringify(d)); eq(d.amount, 30_000); eq(await balance(), b + 30_000) })
await check('a deposit with an impossible note count is refused', async () => eq((await atm('deposit', { session: S, notes: { 20: -1 } })).status, 400))
await check('sending money moves it once, even if the request repeats', async () => {
  const b = await balance(); const l = await atm('lookup', { session: S, accountNumber: savings.accountNumber }); eq(l.status, 200)
  const body = { session: S, toAccountNumber: savings.accountNumber, amount: '100', idempotencyKey: 'idem-key-123456789012' }
  eq((await atm('transfer', body)).status, 200); eq((await atm('transfer', body)).status, 200); eq(await balance(), b - 10_000)
})
await check('finishing the session ends it', async () => { eq((await atm('end-session', { session: S })).ok, true); eq((await atm('balance', { session: S })).status, 401) })

// Cash codes
let code
await check('a Cash Send made in the app is collected at the ATM once, with its withdrawal PIN', async () => {
  const c = await app('cash-send', { amount: '600', withdrawalPin: '4826', appPin: '482913', requestKey: crypto.randomUUID(), accountNumber: everyday.accountNumber }); eq(c.status, 200, JSON.stringify(c)); code = c.code
  eq((await atm('cashcode-redeem', { code })).status, 400) // no PIN
  eq((await atm('cashcode-redeem', { code, pin: '1111' })).status, 403) // wrong PIN (counted)
  const b = (await app('accounts', undefined, 'GET')).accounts.find(a => a.type === 'Everyday').balance
  const r = await atm('cashcode-redeem', { code, pin: '4826' }); eq(r.status, 200, JSON.stringify(r)); eq(r.amount, 60_000)
  eq((await atm('withdraw-result', { reference: r.reference, dispensed: true })).ok, true)
  eq((await app('accounts', undefined, 'GET')).accounts.find(a => a.type === 'Everyday').balance, b - 60_000)
  eq((await atm('cashcode-redeem', { code, pin: '4826' })).status, 404)
})
await check('repeated wrong cash codes pause cash codes on that machine', async () => {
  const seen = []; for (let i = 0; i < 6; i++) seen.push((await atm('cashcode-redeem', { code: String(1000000000 + i * 7), pin: '4826' })).status)
  ok(seen.includes(404) && seen.at(-1) === 429, `statuses ${seen}`)
})
let failed = 0
for (const [n, p, m] of results) { console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p ? '' : `\n      ${m}`}`); if (!p) failed++ }
console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0)
