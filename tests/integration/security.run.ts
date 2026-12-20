// Run: BANKING_LIVE=true DATABASE_URL=file:/tmp/sec.db PAYLOAD_SECRET=... npx payload run tests/integration/security.run.ts
import { cassettesOf, notesIn } from '../../src/lib/atm'
import { getPayload } from 'payload'
import config from '../../src/payload.config'
import assert from 'node:assert/strict'
import { luhnCheckDigit } from '../../src/lib/money'
import { ensureGeneralLedger, inLedgerTransaction, postAtmCashWithdrawal, reverseAtmCashWithdrawal, loanOutstanding, postAdjustment, postDeposit, postLoanDisbursement, postLoanRepayment, postPayment, postTransfer, postWithdrawal } from '../../src/lib/ledger'
import { compareAndSetBalance, depositAccountFor, reconcile, settlementAccountFor, trialBalance, writeJournal } from '../../src/lib/gl'
import { hashCashCode } from '../../src/lib/cash-code'
import { isFenced, rollbackOrFence, resetFenceForTests } from '../../src/lib/db-transactions'
import { monthlyInterest, runInterest } from '../../src/lib/interest'
import { runDueSchedules } from '../../src/lib/scheduled-transfers'

const payload = await getPayload({ config })
const results: [string, boolean, string?][] = []
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push([name, true]) } catch (e) { results.push([name, false, e instanceof Error ? e.message : String(e)]) }
}
// Only a deliberate refusal counts as "denied": a Payload access error or an APIError raised by a banking rule,
// with a 4xx status. A storage or code failure (5xx or no status) or a field-validation error (the test sent bad
// data) fails the check, so a broken call can never pass as a security denial.
const denied = async (p: Promise<unknown>) => {
  try { await p } catch (e) {
    const err = e as { name?: string; status?: number; message?: string }
    const status = typeof err?.status === 'number' ? err.status : 0
    if (err?.name === 'ValidationError') throw new Error(`rejected by field validation, not by a security rule: ${err.message}`)
    if (status < 400 || status >= 500) throw new Error(`rejected by an unexpected error, not a deliberate refusal: ${err?.name} ${status || 'no status'} ${err?.message}`)
    return
  }
  throw new Error('was allowed but should be denied')
}
const run = Date.now().toString().slice(-6)
const riskLimitsTest = () => Math.round(Number(process.env.RISK_LARGE_AMOUNT_ZMW || 10000) * 100)
const mkAccountNumber = (n: number) => { const b = `10${run}${String(n).padStart(3, '0')}`; return `${b}${luhnCheckDigit(b)}` }
// Staff in these checks have passed the second sign-in step for the session TEST_SID, as in production (the
// two-step check itself is tested separately below).
const TEST_SID = `test-session-${run}`
const mkAdmin = async (role: string, n: string) => Object.assign(await payload.create({ collection: 'admins', overrideAccess: true, data: { email: `${n}-${run}@test.local`, password: 'Test-pass-123456!', role: role as never, mfaEnabledAt: new Date().toISOString(), mfaSessions: [{ sid: TEST_SID, at: new Date().toISOString() }] } as never }), { _sid: TEST_SID })
const mkUser = (n: string) => payload.create({ collection: 'users', overrideAccess: true, data: { email: `${n}-${run}@test.local`, password: 'Test-pass-123456!', name: `Customer ${n}` } as never })
const mkAccount = (owner: number, n: number) => payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mkAccountNumber(n), owner, status: 'approved', type: 'Everyday' } as never })
const balance = async (id: number) => (await payload.findByID({ collection: 'accounts', id, overrideAccess: true })).balance ?? 0

await mkAdmin('super-admin', 'root')
const ops1 = await mkAdmin('operations', 'ops1'), ops2 = await mkAdmin('operations', 'ops2'), teller = await mkAdmin('teller', 'teller'), support = await mkAdmin('support', 'support')
const alice = await mkUser('alice'), bob = await mkUser('bob')
const a = await mkAccount(alice.id as number, 1), b = await mkAccount(bob.id as number, 2)
await postDeposit(payload, undefined, { accountId: a.id, amount: 100_000, method: 'cash', externalReference: `seed-a-${run}` })
await postDeposit(payload, undefined, { accountId: b.id, amount: 50_000, method: 'cash', externalReference: `seed-b-${run}` })
const as = (user: unknown) => ({ user: user as never, overrideAccess: false as const })
const asOps1 = () => as({ ...ops1, collection: 'admins' }), asOps2 = () => as({ ...ops2, collection: 'admins' })
// Staff decisions go through src/lib/staff-decisions.ts (the staff queue); the admin panel and API cannot make them.
const decisions = await import('../../src/lib/staff-decisions')
const staffOf = (u: unknown) => ({ id: (u as { id: number }).id, role: (u as { role?: string }).role ?? null })
const decideAs = (collection: 'withdrawal-requests' | 'bill-payments', id: unknown, u: unknown, data: Record<string, unknown>) =>
  decisions.decideRequest(payload, staffOf(u), { collection, id: id as number, decision: data.status === 'approved' ? 'approve' : data.status === 'paid' ? 'pay' : 'reject', note: data.staffNote as string | undefined })
// ATM cash moves only through approved cash events: recorded by one operations user, approved by another.
// Test terminals have one kwacha cassette per banknote, at positions K10 … K200 (capacity 10,000).
const KWACHA_CASSETTES = [10, 20, 50, 100, 200].map(d => ({ position: `K${d}`, currency: 'ZMW', denomination: d, capacity: 10_000, status: 'in-service' }))
const mkAtm = (id: string) => payload.create({ collection: 'atms', overrideAccess: true, data: { terminalId: id, displayName: 'Test ATM', status: 'maintenance', location: { address: 'Test road', city: 'Lusaka' }, newTerminalKey: `k${id}`.padEnd(40, 'x'), cassettes: KWACHA_CASSETTES } as never })
type KwachaNotes = { notes10?: number; notes20?: number; notes50?: number; notes100?: number; notes200?: number }
/** Cash event lines for kwacha notes by denomination; a count lists every cassette (missing ones are 0). */
const linesFor = (kind: string, notes: KwachaNotes) => [10, 20, 50, 100, 200].map(d => ({ position: `K${d}`, notes: (notes as Record<string, number>)[`notes${d}`] ?? 0 })).filter(l => kind === 'count' || l.notes > 0)
const cashEvent = async (atm: number | string, kind: 'load' | 'unload' | 'count', notes: KwachaNotes) => {
  const ev = await payload.create({ collection: 'atm-cash-events', ...asOps1(), data: { atm, kind, lines: linesFor(kind, notes), reason: 'Test CIT slip 0001' } as never })
  return payload.update({ collection: 'atm-cash-events', id: ev.id, ...asOps2(), data: { status: 'approved' } as never })
}
const kwachaIn = async (id: number | string) => notesIn(cassettesOf(await payload.findByID({ collection: 'atms', id, overrideAccess: true })), 'ZMW')
const cassetteOf = async (id: number | string) => { const c = await kwachaIn(id); return { 20: c[20] ?? 0, 50: c[50] ?? 0, 100: c[100] ?? 0 } } // K20-K100 only: these checks load no K10 or K200 notes
/** The terminal's cassette rows as a form would send them, with some notes changed. */
const rowsWithNotes = async (id: number | string, notes: Record<number, number>) => ((await payload.findByID({ collection: 'atms', id, overrideAccess: true })).cassettes ?? []).map(c => ({ ...c, notes: notes[c.denomination] ?? c.notes }))
const cashAtm = await mkAtm(`C${run}`)
await cashEvent(cashAtm.id, 'load', { notes20: 100, notes50: 100, notes100: 100 })
const k20 = (n: number) => ({ atmId: cashAtm.id, notes: { 20: n }, direction: 'remove' as const })
const money = await import('../../src/lib/staff-money')
// Adjustments, loans and cash codes are created and decided only through src/lib/staff-money.ts (one ledger transaction each).
const adj = (user: unknown, data: Record<string, unknown>) => money.createAdjustment(payload, staffOf(user), { accountId: (data.account ?? a.id) as number, kind: (data.kind ?? 'fee') as string, direction: data.direction as string | undefined, amountKwacha: data.amountKwacha ?? 10, reason: (data.reason ?? 'Test fee') as string, relatedReference: data.relatedReference as string | undefined })
// Every other field the caller sends (such as an approver's amount) is passed on too, so a test can show it is ignored.
const decideAdj = (id: unknown, user: unknown, data: Record<string, unknown>) => money.decideAdjustment(payload, staffOf(user), { ...data, id: id as number, decision: data.status === 'posted' ? 'approve' : 'reject', note: data.decisionNote as string | undefined } as never)
const loanDecision: Record<string, 'approve' | 'decline' | 'disburse' | 'review'> = { approved: 'approve', declined: 'decline', disbursed: 'disburse', 'in-review': 'review' }
const decideLoanAs = (id: unknown, user: unknown, data: Record<string, unknown>) => money.decideLoan(payload, staffOf(user), { id: id as number, decision: loanDecision[String(data.status)] ?? ('none' as never), note: data.staffNote as string | undefined, interestRatePct: data.interestRatePct, agreementSigned: data.agreementSigned as boolean | undefined })
let pending: { id: number | string } | undefined

await check('employees cannot create a transaction (move money) directly', () => denied(payload.create({ collection: 'transactions', ...as({ ...teller, collection: 'admins' }), data: { account: a.id, owner: alice.id, amount: 100, direction: 'debit', type: 'withdrawal' } as never })))
await check('employees cannot edit an account balance', async () => { await payload.update({ collection: 'accounts', id: a.id, ...as({ ...ops1, collection: 'admins' }), data: { balance: 999_999_999 } as never }); assert.equal(await balance(a.id as number), 100_000) })
await check('employees cannot create or alter withdrawal requests for customers', () => denied(payload.create({ collection: 'withdrawal-requests', ...as({ ...ops1, collection: 'admins' }), data: { account: a.id, owner: alice.id, amount: 100, payoutMethod: 'bank-account', payoutDetails: 'x' } as never })))
await check('employees cannot create or edit beneficiaries', () => denied(payload.create({ collection: 'beneficiaries', ...as({ ...ops1, collection: 'admins' }), data: { owner: alice.id, name: 'X', accountNumber: mkAccountNumber(9) } as never })))
await check('teller and support cannot post adjustments', async () => { await denied(adj({ ...teller, collection: 'admins' }, {})); await denied(adj({ ...support, collection: 'admins' }, {})) })
await check('customers cannot post adjustments or read others’ accounts', async () => {
  await denied(adj({ ...alice, collection: 'users' }, { direction: 'credit', kind: 'adjustment' }))
  const seen = await payload.find({ collection: 'accounts', ...as({ ...alice, collection: 'users' }), limit: 50 })
  assert.ok(seen.docs.every(d => d.id === a.id), 'alice saw another customer account')
  await denied(payload.findByID({ collection: 'accounts', id: b.id, ...as({ ...alice, collection: 'users' }) }))
  const tx = await payload.find({ collection: 'transactions', ...as({ ...alice, collection: 'users' }), limit: 200 })
  assert.ok(tx.docs.every(d => (typeof d.owner === 'object' ? d.owner.id : d.owner) === alice.id))
})
await check('customers cannot edit balances', async () => { await payload.update({ collection: 'accounts', id: a.id, ...as({ ...alice, collection: 'users' }), data: { balance: 9e9 } as never }).catch(() => {}); assert.equal(await balance(a.id as number), 100_000) })
await check('a staff debit waits for approval and does not move money', async () => {
  pending = await adj({ ...ops1, collection: 'admins' }, { amountKwacha: 10 })
  assert.equal((pending as never as { status: string }).status, 'pending-approval')
  assert.equal(await balance(a.id as number), 100_000)
})
await check('the same employee cannot approve their own debit', async () => {
  await denied(decideAdj(pending!.id, { ...ops1, collection: 'admins' }, { status: 'posted' }))
  assert.equal(await balance(a.id as number), 100_000)
})
await check('a teller cannot approve a debit', () => denied(decideAdj(pending!.id, { ...teller, collection: 'admins' }, { status: 'posted' })))
await check('a second operations user approves and the ledger posts once', async () => {
  const done = await decideAdj(pending!.id, { ...ops2, collection: 'admins' }, { status: 'posted' })
  assert.equal((done as never as { status: string }).status, 'posted'); assert.ok((done as never as { transaction: unknown }).transaction)
  assert.equal(await balance(a.id as number), 99_000)
  await denied(decideAdj(pending!.id, { ...ops2, collection: 'admins' }, { status: 'posted' }))
  assert.equal(await balance(a.id as number), 99_000)
})
await check('an approver cannot change the amount while approving', async () => {
  const p = await adj({ ...ops1, collection: 'admins' }, { amountKwacha: 5 })
  await decideAdj(p.id, { ...ops2, collection: 'admins' }, { status: 'posted', amountKwacha: 1 })
  assert.equal(await balance(a.id as number), 99_000 - 500)
})
await check('a rejected debit never posts and needs a reason', async () => {
  const p = await adj({ ...ops1, collection: 'admins' }, { amountKwacha: 20 })
  await denied(decideAdj(p.id, { ...ops2, collection: 'admins' }, { status: 'rejected' }))
  await decideAdj(p.id, { ...ops2, collection: 'admins' }, { status: 'rejected', decisionNote: 'Not supported' })
  assert.equal(await balance(a.id as number), 98_500)
})
await check('adjustment history cannot be deleted', () => denied(payload.delete({ collection: 'adjustments', id: pending!.id, ...as({ ...ops2, collection: 'admins' }) })))
await check('a credit refund posts straight away and adds to the balance', async () => {
  const r = await adj({ ...ops1, collection: 'admins' }, { kind: 'refund', amountKwacha: 5 })
  assert.equal((r as never as { status: string }).status, 'posted'); assert.equal(await balance(a.id as number), 99_000)
})
await check('repeating a transfer with the same idempotency key moves money once', async () => {
  const before = await balance(a.id as number)
  const t = { fromAccountNumber: a.accountNumber, toAccountNumber: b.accountNumber, amount: 1_000, narrative: 'x', idempotencyKey: `idem-${run}`, ownerId: alice.id as number }
  await postTransfer(payload, t); const again = await postTransfer(payload, t)
  assert.equal(again.repeated, true); assert.equal(await balance(a.id as number), before - 1_000)
})
await check('parallel identical transfers do not double-spend', async () => {
  const before = await balance(a.id as number)
  const t = { fromAccountNumber: a.accountNumber, toAccountNumber: b.accountNumber, amount: 1_000, narrative: 'x', idempotencyKey: `par-${run}`, ownerId: alice.id as number }
  await Promise.allSettled([postTransfer(payload, t), postTransfer(payload, t), postTransfer(payload, t)])
  assert.equal(await balance(a.id as number), before - 1_000)
})
await check('parallel different transfers cannot overdraw the account', async () => {
  const start = await balance(a.id as number)
  const tries = await Promise.allSettled([1, 2, 3, 4].map(i => postTransfer(payload, { fromAccountNumber: a.accountNumber, toAccountNumber: b.accountNumber, amount: Math.floor(start * 0.6), narrative: 'x', idempotencyKey: `over-${run}-${i}`, ownerId: alice.id as number })))
  const ok = tries.filter(t => t.status === 'fulfilled').length
  assert.ok(ok <= 1, `${ok} transfers succeeded`); assert.ok((await balance(a.id as number)) >= 0)
})
await check('a customer cannot transfer from someone else’s account', () => denied(postTransfer(payload, { fromAccountNumber: b.accountNumber, toAccountNumber: a.accountNumber, amount: 1_000, narrative: 'x', idempotencyKey: `steal-${run}`, ownerId: alice.id as number })))
await check('a withdrawal needs two different staff to approve and pay', async () => {
  const w = await payload.create({ collection: 'withdrawal-requests', overrideAccess: true, data: { reference: `W-${run}`, account: a.id, owner: alice.id, amount: 1_000, payoutMethod: 'bank-account', payoutDetails: 'Test bank 123', status: 'pending' } as never })
  const upd = (u: unknown, status: string) => decideAs('withdrawal-requests', w.id, u, { status })
  const before = await balance(a.id as number)
  await denied(upd(ops1, 'paid'))
  await upd(ops1, 'approved')
  assert.equal(await balance(a.id as number), before)
  await denied(upd(ops1, 'paid'))
  await denied(upd(teller, 'paid'))
  await upd(ops2, 'paid')
  assert.equal(await balance(a.id as number), before - 1_000)
  await upd(ops2, 'paid').catch(() => {})
  assert.equal(await balance(a.id as number), before - 1_000) // repeating cannot pay twice
})
await check('a bill payment needs two different staff to approve and pay', async () => {
  const w = await payload.create({ collection: 'bill-payments', overrideAccess: true, data: { reference: `B-${run}`, account: a.id, owner: alice.id, category: 'other', biller: 'Test biller', customerReference: '1', amount: 500, status: 'pending' } as never })
  const upd = (u: unknown, status: string) => decideAs('bill-payments', w.id, u, { status })
  const before = await balance(a.id as number)
  await denied(upd(ops1, 'paid')); await upd(ops1, 'approved'); await denied(upd(ops1, 'paid'))
  await upd(ops2, 'paid'); assert.equal(await balance(a.id as number), before - 500)
})
await check('nobody (customer or employee) can create a scheduled transfer directly', async () => {
  const data = { owner: alice.id, account: a.id, toAccountNumber: b.accountNumber, amount: 100, frequency: 'once', nextRunAt: new Date().toISOString() } as never
  await denied(payload.create({ collection: 'scheduled-transfers', ...as({ ...alice, collection: 'users' }), data }))
  await denied(payload.create({ collection: 'scheduled-transfers', ...as({ ...ops1, collection: 'admins' }), data }))
})
await check('a due scheduled transfer is sent once, even if the runner is called twice', async () => {
  const before = await balance(a.id as number)
  const s = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, data: { owner: alice.id, account: a.id, toAccountNumber: b.accountNumber, amount: 1_500, frequency: 'monthly', nextRunAt: new Date(Date.now() - 1000).toISOString() } as never })
  await Promise.all([runDueSchedules(payload), runDueSchedules(payload)])
  await runDueSchedules(payload)
  assert.equal(await balance(a.id as number), before - 1_500)
  const after = await payload.findByID({ collection: 'scheduled-transfers', id: s.id, overrideAccess: true })
  assert.ok(new Date(after.nextRunAt) > new Date(), 'next run should move to next month'); assert.equal(after.status, 'active')
  await payload.update({ collection: 'scheduled-transfers', id: s.id, overrideAccess: true, data: { status: 'cancelled' } })
})
await check('a scheduled transfer that cannot be paid stops after 3 failures and never overdraws', async () => {
  const before = await balance(a.id as number)
  const s = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, data: { owner: alice.id, account: a.id, toAccountNumber: b.accountNumber, amount: before + 1_000, frequency: 'once', nextRunAt: new Date(Date.now() - 1000).toISOString() } as never })
  for (let i = 0; i < 3; i++) await runDueSchedules(payload)
  const after = await payload.findByID({ collection: 'scheduled-transfers', id: s.id, overrideAccess: true })
  assert.equal(after.status, 'stopped'); assert.equal(await balance(a.id as number), before)
})
await check('first payment to a new recipient above the limit is refused until the beneficiary has cooled off', async () => {
  const carol = await mkUser('carol'); const c = await mkAccount(carol.id as number, 3)
  await postDeposit(payload, undefined, { accountId: c.id, amount: 500_000, method: 'cash', externalReference: `seed-c-${run}` })
  const t = (key: string) => postTransfer(payload, { fromAccountNumber: c.accountNumber, toAccountNumber: a.accountNumber, amount: 300_000, narrative: 'x', idempotencyKey: key, ownerId: carol.id as number })
  await denied(t(`cool1-${run}`))
  await payload.create({ collection: 'beneficiaries', overrideAccess: true, data: { owner: carol.id, name: 'Alice', kind: 'manshya', accountNumber: a.accountNumber } as never })
  await denied(t(`cool2-${run}`)) // saved just now, still cooling off
  const old = await payload.find({ collection: 'beneficiaries', overrideAccess: true, where: { owner: { equals: carol.id } } })
  await payload.db.updateOne({ collection: 'beneficiaries', id: old.docs[0].id, data: { createdAt: new Date(Date.now() - 25 * 3_600_000).toISOString() } as never, returning: false })
  await t(`cool3-${run}`)
})
await check('a locked fixed deposit cannot be debited before its date, and staff cannot unlock it', async () => {
  const sv = await payload.create({ collection: 'accounts', overrideAccess: true, context: { ledger: true }, data: { accountNumber: mkAccountNumber(4), owner: alice.id, status: 'active', type: 'Savings', lockedUntil: new Date(Date.now() + 40 * 86_400_000).toISOString() } as never })
  await postDeposit(payload, undefined, { accountId: sv.id, amount: 5_000, method: 'cash', externalReference: `seed-sv-${run}` })
  const move = () => postTransfer(payload, { fromAccountNumber: sv.accountNumber, toAccountNumber: a.accountNumber, amount: 1_000, narrative: 'x', idempotencyKey: `lock-${run}-${Math.random()}`, ownerId: alice.id as number })
  await denied(move())
  await payload.update({ collection: 'accounts', id: sv.id, ...as({ ...ops1, collection: 'admins' }), data: { lockedUntil: new Date(0).toISOString() } as never }).catch(() => {})
  await denied(move()); assert.equal(await balance(sv.id as number), 5_000)
  await payload.update({ collection: 'accounts', id: sv.id, overrideAccess: true, context: { ledger: true }, data: { lockedUntil: new Date(Date.now() - 1000).toISOString() } as never })
  await move(); assert.equal(await balance(sv.id as number), 4_000)
})
await check('loan applications can only be created by the server; staff decisions need a note; decided loans are final', async () => {
  const data = { reference: `LNX-${run}`, owner: alice.id, account: a.id, amount: 100_000, termMonths: 12, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never
  await denied(payload.create({ collection: 'loan-applications', ...as({ ...alice, collection: 'users' }), data }))
  await denied(payload.create({ collection: 'loan-applications', ...as({ ...ops1, collection: 'admins' }), data }))
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data })
  await denied(decideLoanAs(l.id, { ...alice, collection: 'users' }, { status: 'approved', staffNote: 'self' }))
  await denied(decideLoanAs(l.id, { ...support, collection: 'admins' }, { status: 'approved', staffNote: 'x' }))
  await denied(decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved' }))
  const before = await balance(a.id as number)
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'declined', staffNote: 'Not eligible' })
  await denied(decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'approved', staffNote: 'changed mind' }))
  assert.equal(await balance(a.id as number), before) // a decision never moves money
})
await check('loan payout needs a different staff member, a rate and a signed agreement; repayments are capped and retry-safe', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNP-${run}`, owner: alice.id, account: a.id, amount: 120_000, termMonths: 12, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  const upd = (who: unknown, data: object) => decideLoanAs(l.id, who, data as Record<string, unknown>)
  await denied(upd({ ...ops1, collection: 'admins' }, { status: 'disbursed', interestRatePct: 24, agreementSigned: true })) // not approved yet
  await upd({ ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved subject to agreement' })
  const before = await balance(a.id as number)
  await denied(upd({ ...ops1, collection: 'admins' }, { status: 'disbursed', interestRatePct: 24, agreementSigned: true })) // same person
  await denied(upd({ ...ops2, collection: 'admins' }, { status: 'disbursed', agreementSigned: true })) // no rate
  await denied(upd({ ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 24 })) // no agreement
  await denied(upd({ ...support, collection: 'admins' }, { status: 'disbursed', interestRatePct: 24, agreementSigned: true })) // wrong role
  await denied(upd({ ...alice, collection: 'users' }, { status: 'disbursed', outstanding: 0 }))
  assert.equal(await balance(a.id as number), before) // every refusal left the balance alone
  await upd({ ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 24, agreementSigned: true })
  assert.equal(await balance(a.id as number), before + 120_000)
  const d = await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true })
  assert.equal(d.status, 'disbursed'); assert.equal(d.monthlyInstalment, 11_348) // 1,200.00 at 2% a month over 12 months
  assert.equal(d.totalRepayable, 11_348 * 12); assert.equal(await loanOutstanding(payload, undefined, d.reference!, d.totalRepayable!), 11_348 * 12)
  await denied(upd({ ...ops1, collection: 'admins' }, { status: 'declined', staffNote: 'x' })) // disbursed loans are final
  const repay = (amount: number, key: string) => postLoanRepayment(payload, undefined, { accountId: a.id, amount, loanReference: d.reference!, totalRepayable: d.totalRepayable!, idempotencyKey: key })
  const mid = await balance(a.id as number)
  await repay(11_348, `rp-${run}-1`); await repay(11_348, `rp-${run}-1`) // same key twice
  assert.equal(await balance(a.id as number), mid - 11_348)
  assert.equal(await loanOutstanding(payload, undefined, d.reference!, d.totalRepayable!), 11_348 * 11)
  // The loan record moves with each repayment, in the same transaction.
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true })).outstanding, 11_348 * 11)
  await denied(repay(11_348 * 11 + 1, `rp-${run}-2`)) // more than owed
  await repay(11_348 * 11, `rp-${run}-3`)
  assert.equal(await loanOutstanding(payload, undefined, d.reference!, d.totalRepayable!), 0)
  const closed = await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true })
  assert.deepEqual([closed.status, closed.outstanding], ['repaid', 0])
  await denied(repay(1, `rp-${run}-4`))
})
await check('savings interest is correct, off by default, and cannot be paid twice for a month', async () => {
  assert.equal(monthlyInterest(100_000, [], 0, 30, 12), Math.floor((100_000 * 30 * 12) / 100 / 365))
  assert.equal(monthlyInterest(0, [{ at: 5 * 86_400_000, balanceAfter: 100_000 }], 0, 30, 12), Math.floor((100_000 * 25 * 12) / 100 / 365)) // only counts from the day money arrived
  const eve = await mkUser('eve')
  const acc = await payload.create({ collection: 'accounts', overrideAccess: true, context: { ledger: true }, data: { accountNumber: mkAccountNumber(9), owner: eve.id, status: 'active', type: 'Savings' } as never })
  await postDeposit(payload, undefined, { accountId: acc.id, amount: 1_000_000, method: 'cash', externalReference: `int-${run}` })
  const nextMonth = new Date(Date.now() + 33 * 86_400_000)
  delete process.env.SAVINGS_INTEREST_RATE_PCT
  assert.equal((await runInterest(payload, nextMonth)).paid, 0); assert.equal(await balance(acc.id as number), 1_000_000)
  process.env.SAVINGS_INTEREST_RATE_PCT = '12'
  const first = await runInterest(payload, nextMonth); assert.ok(first.paid >= 1)
  const after = await balance(acc.id as number); assert.ok(after > 1_000_000)
  const second = await runInterest(payload, nextMonth); assert.equal(second.paid, 0); assert.equal(await balance(acc.id as number), after)
  const rows = await payload.find({ collection: 'transactions', overrideAccess: true, where: { and: [{ account: { equals: acc.id } }, { type: { equals: 'interest' } }] } })
  assert.equal(rows.totalDocs, 1)
  delete process.env.SAVINGS_INTEREST_RATE_PCT
})
await check('a customer can hold one Everyday, one Savings plan and one Business account, and no more', async () => {
  const dana = await mkUser('dana')
  const open = (type: string, n: number, status = 'approved') => payload.create({ collection: 'accounts', overrideAccess: true, context: { ledger: true }, data: { accountNumber: mkAccountNumber(n), owner: dana.id, status, type } as never })
  const e = await open('Everyday', 20); await open('Savings', 21); await open('Business', 22)
  await denied(open('Everyday', 23)); await denied(open('Savings', 24)); await denied(open('Business', 25))
  await denied(payload.create({ collection: 'accounts', ...as({ ...dana, collection: 'users' }), data: { accountNumber: mkAccountNumber(26), owner: dana.id, type: 'Business' } as never })) // customers cannot create accounts themselves
  await payload.update({ collection: 'accounts', id: e.id, overrideAccess: true, context: { ledger: true }, data: { status: 'closed' } as never })
  await open('Everyday', 27, 'pending-approval') // closing frees the slot
  const held = await payload.count({ collection: 'accounts', overrideAccess: true, where: { and: [{ owner: { equals: dana.id } }, { status: { not_in: ['closed', 'declined'] } }] } })
  assert.equal(held.totalDocs, 3)
})
await check('ledger is balanced: balances equal the sum of postings', async () => {
  for (const acc of [a, b]) {
    const tx = await payload.find({ collection: 'transactions', overrideAccess: true, where: { account: { equals: acc.id } }, limit: 1000, pagination: false })
    const sum = tx.docs.reduce((s, t) => s + (t.direction === 'credit' ? t.amount : -t.amount), 0)
    assert.equal(sum, await balance(acc.id as number))
  }
})

// ---- ATM: settling a payout the machine never confirmed ----
{
  const u = await mkUser('atmcust'), acc = await mkAccount(u.id as number, 71)
  await postDeposit(payload, undefined, { accountId: acc.id, amount: 500_000, method: 'cash', externalReference: `atm-seed-${run}` })
  const term = await mkAtm(`T${run}`)
  await cashEvent(term.id, 'load', { notes20: 10, notes50: 10, notes100: 10 })
  const unconfirmed = async (ref: string) => {
    const w = await postWithdrawal(payload, undefined, { accountId: acc.id, amount: 50_000, reference: ref, payout: 'ATM test', cassette: { atmId: term.id, notes: { 100: 5 }, direction: 'remove' } })
    return payload.create({ collection: 'atm-transactions', overrideAccess: true, data: { reference: ref, terminal: term.id, type: 'withdrawal', status: 'unconfirmed', account: acc.id, owner: u.id, amount: 50_000, notes: { '20': 0, '50': 0, '100': 5 }, ledgerReference: w.reference } as never })
  }
  const resolve = (user: object, id: number, data: object) => payload.update({ collection: 'atm-transactions', id, ...as(user), data: data as never })
  const t1 = await unconfirmed(`ATMT1${run}`), t2 = await unconfirmed(`ATMT2${run}`)
  await check('a terminal key is stored hashed, never as typed', async () => { const t = await payload.findByID({ collection: 'atms', id: term.id, overrideAccess: true }); assert.ok(t.keyHash && !t.keyHash.includes(`k${run}`)); assert.equal((t as never as Record<string, unknown>).newTerminalKey, undefined) })
  await check('a terminal cannot be created with no key at all', () => denied(payload.create({ collection: 'atms', overrideAccess: true, data: { terminalId: `N${run}`, displayName: 'x', location: { address: 'a', city: 'b' } } as never })))
  await check('a terminal cannot be created without a long key', () => denied(payload.create({ collection: 'atms', overrideAccess: true, data: { terminalId: `S${run}`, displayName: 'x', location: { address: 'a', city: 'b' }, newTerminalKey: 'short' } as never })))
  await check('tellers cannot settle an ATM payout', () => denied(resolve({ ...teller, collection: 'admins' }, t1.id as number, { resolution: 'cash-not-paid', resolutionNote: 'Cash count was over by K500' })))
  await check('settling needs a written note', () => denied(resolve({ ...ops1, collection: 'admins' }, t1.id as number, { resolution: 'cash-not-paid', resolutionNote: 'ok' })))
  await check('staff cannot edit the status or amount of an ATM transaction directly', async () => { await resolve({ ...ops1, collection: 'admins' }, t1.id as number, { status: 'completed', amount: 1 }).catch(() => undefined); const t = await payload.findByID({ collection: 'atm-transactions', id: t1.id, overrideAccess: true }); assert.equal(t.status, 'unconfirmed'); assert.equal(t.amount, 50_000) })
  await check('"cash was not paid" returns the money once and restores the notes', async () => {
    const before = await balance(acc.id as number), cash = await kwachaIn(term.id)
    await resolve({ ...ops1, collection: 'admins' }, t1.id as number, { resolution: 'cash-not-paid', resolutionNote: 'Cassette count was over by K500, camera shows no cash taken' })
    assert.equal(await balance(acc.id as number), before + 50_000)
    assert.equal((await kwachaIn(term.id))[100], (cash[100] ?? 0) + 5)
    assert.equal((await payload.findByID({ collection: 'atm-transactions', id: t1.id, overrideAccess: true })).status, 'reversed')
    await denied(resolve({ ...ops2, collection: 'admins' }, t1.id as number, { resolution: 'cash-not-paid', resolutionNote: 'Trying to return it a second time' }))
    assert.equal(await balance(acc.id as number), before + 50_000)
  })
  await check('"cash was paid" closes the item without moving money', async () => {
    const before = await balance(acc.id as number)
    await resolve({ ...ops2, collection: 'admins' }, t2.id as number, { resolution: 'cash-paid', resolutionNote: 'Cash count matches, customer collected cash' })
    assert.equal(await balance(acc.id as number), before); assert.equal((await payload.findByID({ collection: 'atm-transactions', id: t2.id, overrideAccess: true })).status, 'completed')
  })
}

// ---- General ledger (double entry) ----
type JLine = { code: string; debit?: number | null; credit?: number | null }
const allJournals = async () => {
  const out: { reference: string; source: string; transaction?: unknown; lines: JLine[] }[] = []
  let page = 1
  for (;;) {
    const r = await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, limit: 500, page })
    out.push(...(r.docs as never[]))
    if (!r.hasNextPage) break
    page++
  }
  return out
}
const sumSide = (lines: JLine[], side: 'debit' | 'credit') => lines.reduce((t, l) => t + (l[side] ?? 0), 0)

await check('every ledger posting has exactly one balanced journal', async () => {
  const txCount = (await payload.count({ collection: 'transactions', overrideAccess: true })).totalDocs
  const journals = (await allJournals()).filter(j => j.transaction)
  assert.equal(journals.length, txCount, `transactions ${txCount}, journals linked to a transaction ${journals.length}`)
  const ids = new Set(journals.map(j => String(j.transaction)))
  assert.equal(ids.size, journals.length, 'a transaction has more than one journal')
  for (const j of journals) assert.equal(sumSide(j.lines, 'debit'), sumSide(j.lines, 'credit'), `journal ${j.reference} is not balanced`)
})

await check('journals exist for every posting type used in this run', async () => {
  const sources = new Set((await allJournals()).map(j => j.source))
  for (const t of ['deposit', 'withdrawal', 'transfer-out', 'transfer-in', 'payment', 'fee', 'refund', 'reversal', 'interest', 'loan-disbursement', 'loan-repayment']) assert.ok(sources.has(t), `no journal for ${t}`)
})

await check('trial balance balances and the general ledger reconciles with customer balances', async () => {
  const tb = await trialBalance(payload)
  assert.equal(tb.totalDebits, tb.totalCredits)
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
})

await check('money goes to the right general ledger accounts', async () => {
  assert.equal(settlementAccountFor('cash'), '1010'); assert.equal(settlementAccountFor('atm'), '1020'); assert.equal(settlementAccountFor('ATM T-001'), '1020')
  assert.equal(settlementAccountFor('bank-transfer'), '1030'); assert.equal(settlementAccountFor('mobile-money'), '1040'); assert.equal(settlementAccountFor('cash code'), '1010')
  assert.equal(depositAccountFor('Everyday'), '2010'); assert.equal(depositAccountFor('Savings'), '2020'); assert.equal(depositAccountFor('Business'), '2030')
  assert.throws(() => settlementAccountFor('carrier pigeon'), /No general ledger account is set up for the "carrier pigeon" channel/)
  const depTx = (await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1, where: { reference: { equals: `DEP-seed-a-${run}` } } })).docs[0]
  const dep = (await allJournals()).find(j => String(j.transaction) === String(depTx?.id))
  assert.ok(dep, 'seed deposit journal missing')
  assert.deepEqual(dep!.lines.map(l => [l.code, l.debit ?? 0, l.credit ?? 0]).sort(), [['1010', 100_000, 0], ['2010', 0, 100_000]].sort())
  // Exact loan allocation: customer credited the principal; receivable booked at the full amount agreed; the difference in unearned interest.
  const loan = (await payload.find({ collection: 'loan-applications', overrideAccess: true, depth: 0, limit: 1, where: { reference: { equals: `LNP-${run}` } } })).docs[0]
  assert.ok(loan?.disbursementTransaction, 'test loan was not paid out')
  const dt = loan.disbursementTransaction
  const lj = (await allJournals()).find(j => String(j.transaction) === String(typeof dt === 'object' && dt ? dt.id : dt))
  assert.ok(lj, 'loan payout journal missing')
  const byCode = (code: string, side: 'debit' | 'credit') => lj!.lines.filter(l => l.code === code).reduce((t, l) => t + (l[side] ?? 0), 0)
  const principal = loan.amount!, total = loan.totalRepayable!
  assert.ok(total > principal, 'test loan should carry interest')
  assert.equal(byCode('2010', 'credit'), principal)
  assert.equal(byCode('1200', 'debit'), total)
  assert.equal(byCode('2300', 'credit'), total - principal)
})

await check('an unbalanced journal is refused and nothing is written', async () => {
  const before = (await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs
  await assert.rejects(inLedgerTransaction(payload, undefined, req => writeJournal(payload, req, { reference: `BAD-${run}`, groupId: 'x', source: 'test', narrative: 'unbalanced', lines: [{ code: '1010', side: 'debit', amount: 100 }, { code: '2010', side: 'credit', amount: 99 }] })), /Journal is not balanced: debits 100, credits 99/)
  await assert.rejects(payload.create({ collection: 'journal-entries', overrideAccess: true, context: { ledger: true }, data: { reference: `BAD2-${run}`, source: 'test', lines: [{ account: 1, code: '1010', debit: 100, credit: 0 }, { account: 2, code: '2010', debit: 0, credit: 50 }] } as never }), /Journal is not balanced: debits 100, credits 50/)
  assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs, before)
})

await check('journals and the chart of accounts cannot be edited, deleted or created by staff', async () => {
  const root = (await payload.find({ collection: 'admins', overrideAccess: true, limit: 1, where: { role: { equals: 'super-admin' } } })).docs[0]
  const su = { ...root, collection: 'admins' }
  const anyJ = await payload.find({ collection: 'journal-entries', overrideAccess: true, limit: 1 })
  await denied(payload.update({ collection: 'journal-entries', id: anyJ.docs[0].id, ...as(su), data: { narrative: 'edited' } }))
  await denied(payload.delete({ collection: 'journal-entries', id: anyJ.docs[0].id, ...as(su) }))
  await denied(payload.create({ collection: 'journal-entries', ...as(su), data: { reference: `STAFF-${run}`, source: 'manual', lines: [] } as never }))
  const gl = await payload.find({ collection: 'gl-accounts', overrideAccess: true, limit: 1 })
  await denied(payload.update({ collection: 'gl-accounts', id: gl.docs[0].id, ...as(su), data: { name: 'renamed' } }))
  await denied(payload.delete({ collection: 'gl-accounts', id: gl.docs[0].id, ...as(su) }))
  await denied(payload.create({ collection: 'gl-accounts', ...as(su), data: { code: '9999', name: 'x', type: 'asset' } as never }))
})

await check('customers cannot read the general ledger', async () => {
  await denied(payload.find({ collection: 'journal-entries', ...as({ ...alice, collection: 'users' }), limit: 5 }))
  await denied(payload.find({ collection: 'gl-accounts', ...as({ ...alice, collection: 'users' }), limit: 5 }))
})

await check('the database balance guard refuses a stale write, even without the ledger lock', async () => {
  const before = await balance(a.id as number)
  const tx = await payload.db.beginTransaction()
  const req = tx ? { transactionID: tx } : {}
  const stale = await compareAndSetBalance(payload, req as never, a.id, before - 1, before + 999)
  if (tx) await payload.db.commitTransaction(tx)
  assert.equal(stale, false, 'a write based on a stale balance was accepted')
  assert.equal(await balance(a.id as number), before)
  const negative = await compareAndSetBalance(payload, {} as never, a.id, before, -1)
  assert.equal(negative, false, 'a negative balance was accepted')
  assert.equal(await balance(a.id as number), before)
})

await check('a reversal from an ATM returns money to cash in ATMs, other reversals go to suspense', async () => {
  await postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 2_000, reason: 'test ATM', contra: '1020', cassette: { ...k20(1), direction: 'add' } })
  await postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 300, reason: 'test other' })
  const recent = await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, limit: 2, sort: '-createdAt', where: { source: { equals: 'reversal' } } })
  const codes = recent.docs.flatMap(j => (j.lines ?? []).filter(l => (l.debit ?? 0) > 0).map(l => l.code)).sort()
  assert.deepEqual(codes, ['1020', '1900'])
  assert.ok((await reconcile(payload)).ok)
})

await check('a failure after the balance is written rolls the whole posting back', async () => {
  const before = await balance(a.id as number)
  const txBefore = (await payload.count({ collection: 'transactions', overrideAccess: true })).totalDocs
  const jBefore = (await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs
  // An unknown contra account makes the journal fail after the balance and transaction row are written.
  await assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'adjustment', direction: 'credit', amount: 777, reason: 'rollback test', contra: '9999' as never }), /Unknown general ledger account 9999/)
  assert.equal(await balance(a.id as number), before, 'the balance change was not rolled back')
  assert.equal((await payload.count({ collection: 'transactions', overrideAccess: true })).totalDocs, txBefore, 'the transaction row was not rolled back')
  assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs, jBefore)
  assert.ok((await reconcile(payload)).ok)
})

await check('other writes made while a posting is open are kept when that posting rolls back', async () => {
  const before = await balance(a.id as number)
  const marker = `iso-${run}`
  const failing = assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'adjustment', direction: 'credit', amount: 555, reason: 'isolation test', contra: '9999' as never }), /Unknown general ledger account 9999/)
  // Twenty unrelated writes started at the same time as the failing posting.
  const others = Promise.all(Array.from({ length: 20 }, (_, i) => payload.create({ collection: 'notifications', overrideAccess: true, depth: 0, data: { owner: alice.id, title: `${marker}-${i}`, body: 'isolation test', kind: 'account' } as never })))
  await Promise.all([failing, others])
  assert.equal((await payload.count({ collection: 'notifications', overrideAccess: true, where: { title: { like: marker } } })).totalDocs, 20, 'a write from another request was undone by the rollback')
  assert.equal(await balance(a.id as number), before)
  assert.ok((await reconcile(payload)).ok)
})

await check('a deposit with a 114-character reference posts with one bounded journal', async () => {
  const ext = `LONG-${run}-`.padEnd(114, 'X')
  assert.equal(ext.length, 114)
  const row = await postDeposit(payload, undefined, { accountId: a.id, amount: 1_234, method: 'bank-transfer', externalReference: ext })
  const journals = await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, limit: 5, where: { transaction: { equals: row.id } } })
  assert.equal(journals.totalDocs, 1, 'expected exactly one journal for the deposit')
  assert.equal(journals.docs[0].reference, `JE-${row.id}`, 'journal reference must be bounded and based on the transaction id')
  assert.ok((await reconcile(payload)).ok)
})

await check('a loan payout that posted but was not saved as paid out completes on retry without paying twice', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNR-${run}`, owner: alice.id, account: a.id, amount: 50_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  const before = await balance(a.id as number)
  // At 0% over 6 months the payout screen calculates ceil(50000 / 6) x 6 = 50,004 ngwee repayable.
  // The posting commits, then (simulated) saving the loan as disbursed fails: the loan is still "approved".
  await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 50_000, loanReference: `LNR-${run}`, totalRepayable: 50_004 })
  assert.equal(await balance(a.id as number), before + 50_000)
  assert.equal((await reconcile(payload)).ok, false, 'reconciliation must flag the stranded payout until the loan is completed')
  await decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 0, agreementSigned: true })
  assert.equal(await balance(a.id as number), before + 50_000, 'the loan was paid twice')
  assert.equal((await payload.count({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: `LOAN-LNR-${run}` } } })).totalDocs, 1)
  const done = await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })
  assert.equal(done.status, 'disbursed'); assert.equal(done.totalRepayable, 50_004)
  const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1, where: { reference: { equals: `LOAN-LNR-${run}` } } })).docs[0]
  const j = (await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, limit: 5, where: { transaction: { equals: tx.id } } })).docs
  assert.equal(j.length, 1)
  const sum = (code: string, side: 'debit' | 'credit') => (j[0].lines ?? []).filter(x => x.code === code).reduce((t, x) => t + (x[side] ?? 0), 0)
  assert.equal(sum('1200', 'debit'), 50_004); assert.equal(sum('2010', 'credit'), 50_000); assert.equal(sum('2300', 'credit'), 4)
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
  // A retry with a different amount is refused rather than silently accepted.
  await assert.rejects(postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 60_000, loanReference: `LNR-${run}` }), /already paid out with a different amount/)
})

await check('a payout retry with different terms than the receivable already booked is refused', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNM-${run}`, owner: alice.id, account: a.id, amount: 30_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  const before = await balance(a.id as number)
  // Same formula as the payout screen: reducing balance, instalment rounded up.
  const totalAt = (ratePct: number) => { const r = ratePct / 100 / 12; return Math.ceil(r === 0 ? 30_000 / 6 : (30_000 * r) / (1 - (1 + r) ** -6)) * 6 }
  await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 30_000, loanReference: `LNM-${run}`, totalRepayable: totalAt(24) })
  // Completing at 0% gives a different total than the receivable booked at 24%: refused, nothing moves.
  await denied(decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 0, agreementSigned: true }))
  assert.equal(await balance(a.id as number), before + 30_000)
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })).status, 'approved')
  // Completing with the original terms is accepted, pays nothing more, and the ledgers reconcile.
  await decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 24, agreementSigned: true })
  assert.equal(await balance(a.id as number), before + 30_000)
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })).totalRepayable, totalAt(24))
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
})

await check('a loan whose payout was reversed cannot be completed from that payout', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNV-${run}`, owner: alice.id, account: a.id, amount: 12_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  const before = await balance(a.id as number)
  await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 12_000, loanReference: `LNV-${run}`, totalRepayable: 12_600 })
  // Operations recovers the stranded payout the way staff do (an Adjustment reversal, no account chosen):
  // it mirrors the payout's journal, so loans receivable and unearned interest are unwound too.
  await postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'debit', amount: 12_000, reason: 'stranded payout recovered', relatedReference: `LOAN-LNV-${run}` })
  const revTx = (await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1, sort: '-createdAt', where: { relatedReference: { equals: `LOAN-LNV-${run}` } } })).docs[0]
  const revJ = (await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, limit: 1, where: { transaction: { equals: revTx.id } } })).docs[0]
  const rl = (code: string, side: 'debit' | 'credit') => (revJ.lines ?? []).filter(x => x.code === code).reduce((t, x) => t + (x[side] ?? 0), 0)
  assert.equal(rl('2010', 'debit'), 12_000); assert.equal(rl('1200', 'credit'), 12_600); assert.equal(rl('2300', 'debit'), 600)
  assert.equal(await balance(a.id as number), before)
  await denied(decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 0, agreementSigned: true }))
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })).status, 'approved')
  assert.equal(await balance(a.id as number), before)
  // A new decision: the reversed loan can be declined, with a new note, and is then closed.
  await denied(decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'declined' }))
  await decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'declined', staffNote: 'Payout reversed; please reapply' })
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })).status, 'declined')
  await denied(decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'disbursed', interestRatePct: 0, agreementSigned: true }))
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
})

await check('a loan payout can only be reversed in full, once, on its own account', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNP2-${run}`, owner: alice.id, account: a.id, amount: 16_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 16_000, loanReference: `LNP2-${run}`, totalRepayable: 16_002 })
  const rev = (accountId: number | string, amount: number) => postAdjustment(payload, undefined, { accountId, kind: 'reversal', direction: 'debit', amount, reason: 'recovery', relatedReference: `LOAN-LNP2-${run}` })
  await assert.rejects(rev(b.id, 16_000), /only be reversed on the account it was paid into/)
  await assert.rejects(rev(a.id, 6_000), /only be reversed in full/)
  await denied(decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'declined', staffNote: 'Not recovered yet' }))
  await rev(a.id, 16_000)
  await assert.rejects(rev(a.id, 16_000), /already been reversed/)
  // The recovery itself cannot be cancelled afterwards.
  const recoveryRow = (await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1, where: { and: [{ relatedReference: { equals: `LOAN-LNP2-${run}` } }, { type: { equals: 'reversal' } }] } })).docs[0]
  await assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 16_000, reason: 'cancel recovery', relatedReference: recoveryRow.reference }), /recovered a loan payout and cannot be cancelled/)
  await decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'declined', staffNote: 'Payout fully recovered' })
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })).status, 'declined')
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
})

await check('while payouts are paused nothing new leaves the bank, but deposits, transfers and recoveries still work', async () => {
  const before = await balance(a.id as number)
  process.env.PAYOUTS_PAUSED = 'true'
  try {
    await assert.rejects(postWithdrawal(payload, undefined, { accountId: a.id, amount: 1_000, reference: `PZW-${run}`, payout: 'ATM T-1' }), /Payouts are paused/)
    await assert.rejects(postPayment(payload, undefined, { accountId: a.id, amount: 1_000, reference: `PZP-${run}`, narrative: 'bill' }), /Payouts are paused/)
    await assert.rejects(postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 1_000, loanReference: `PZL-${run}`, totalRepayable: 1_000 }), /Payouts are paused/)
    assert.equal(await balance(a.id as number), before)
    await postDeposit(payload, undefined, { accountId: a.id, amount: 2_000, method: 'cash', externalReference: `PZD-${run}` })
    await postTransfer(payload, { fromAccountNumber: a.accountNumber, toAccountNumber: b.accountNumber, amount: 500, narrative: 'during pause', idempotencyKey: `pz-${run}`, ownerId: alice.id as number })
    await postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 2_000, reason: 'ATM cash not paid', contra: '1020', cassette: { ...k20(1), direction: 'add' } })
    assert.equal(await balance(a.id as number), before + 2_000 - 500 + 2_000)
  } finally { delete process.env.PAYOUTS_PAUSED }
  assert.ok((await reconcile(payload)).ok)
})

await check('a late payout save cannot reopen a loan that has been repaid', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNZ-${run}`, owner: alice.id, account: a.id, amount: 6_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 6_000, loanReference: `LNZ-${run}`, totalRepayable: 6_000, loan: { id: l.id, interestRatePct: 0, monthlyInstalment: 1_000, disbursedBy: ops2.id } })
  await postLoanRepayment(payload, undefined, { accountId: a.id, amount: 6_000, loanReference: `LNZ-${run}`, totalRepayable: 6_000, idempotencyKey: `lnz-${run}` })
  await payload.update({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0, context: { loanRepayment: true }, data: { outstanding: 0, status: 'repaid' } as never })
  // The staff save that started the payout arrives late: it must not turn the repaid loan back into an open one.
  await denied(decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 0, agreementSigned: true }))
  const after = await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })
  assert.equal(after.status, 'repaid'); assert.equal(after.outstanding, 0)
  // A repayment cannot be reversed with an adjustment (it would restore debt the loan record shows as paid).
  await assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 6_000, reason: 'undo repayment', relatedReference: `LRP-lnz-${run}` }), /Loan repayments cannot be reversed with an adjustment yet/)
  assert.ok((await reconcile(payload)).ok)
})

await check('an approved loan without a reversed payout cannot be declined', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LND-${run}`, owner: alice.id, account: a.id, amount: 10_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  await denied(decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'declined', staffNote: 'Changed mind' }))
})

await check('a fee that refers to a payout does not block completing its loan', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNF-${run}`, owner: alice.id, account: a.id, amount: 18_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 18_000, loanReference: `LNF-${run}`, totalRepayable: 18_000 })
  await postAdjustment(payload, undefined, { accountId: a.id, kind: 'fee', direction: 'debit', amount: 100, reason: 'loan arrangement fee', relatedReference: `LOAN-LNF-${run}` })
  await decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 0, agreementSigned: true })
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })).status, 'disbursed')
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
})

await check('a payout saves its loan as disbursed in the same database transaction', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNA-${run}`, owner: alice.id, account: a.id, amount: 15_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  // Called directly, with no outer save of the loan afterwards: the loan must already be saved as disbursed.
  const row = await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 15_000, loanReference: `LNA-${run}`, totalRepayable: 15_000, loan: { id: l.id, interestRatePct: 0, monthlyInstalment: 2_500, disbursedBy: ops2.id } })
  const saved = await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })
  assert.equal(saved.status, 'disbursed'); assert.equal(saved.totalRepayable, 15_000)
  assert.equal(String(typeof saved.disbursementTransaction === 'object' && saved.disbursementTransaction ? saved.disbursementTransaction.id : saved.disbursementTransaction), String(row.id))
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
})

await check('the ledger report is not "ready" without a committed cut-over and a complete chart', async () => {
  const rec = await reconcile(payload)
  const cut = rec.checks.find(c => c.name.startsWith('General ledger cut-over committed')), chart = rec.checks.find(c => c.name === 'Chart of accounts complete')
  assert.ok(cut?.ok && chart?.ok, 'cut-over and chart checks must be present and passing')
})

await check('a payout made before general-ledger cut-over books only its receivable when the loan is completed', async () => {
  const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LNL-${run}`, owner: alice.id, account: a.id, amount: 20_000, termMonths: 4, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
  await decideLoanAs(l.id, { ...ops1, collection: 'admins' }, { status: 'approved', staffNote: 'Approved' })
  // Simulate the old ledger: the customer was credited and a transaction row written, with no journal; the credit
  // is inside the account's opening balance, which cut-over booked against migration suspense.
  const before = await balance(a.id as number)
  await inLedgerTransaction(payload, undefined, async req => {
    assert.ok(await compareAndSetBalance(payload, req, a.id, before, before + 20_000))
    await payload.create({ collection: 'transactions', req, overrideAccess: true, context: { ledger: true }, depth: 0, data: { reference: `LOAN-LNL-${run}`, account: a.id, owner: alice.id, type: 'loan-disbursement', direction: 'credit', amount: 20_000, balanceAfter: before + 20_000, narrative: 'legacy payout', groupId: `legacy-${run}`, status: 'posted' } as never })
    await writeJournal(payload, req, { reference: `OPEN-LEGACY-${run}`, groupId: 'gl-cutover', source: 'opening-balance', narrative: 'legacy opening', lines: [{ code: '2010', side: 'credit', amount: 20_000, customerAccount: a.id }, { code: '1990', side: 'debit', amount: 20_000 }] })
  })
  await decideLoanAs(l.id, { ...ops2, collection: 'admins' }, { status: 'disbursed', interestRatePct: 24, agreementSigned: true })
  assert.equal(await balance(a.id as number), before + 20_000, 'the legacy loan was paid again')
  const r24 = 0.24 / 12, total24 = Math.ceil((20_000 * r24) / (1 - (1 + r24) ** -4)) * 4
  assert.equal((await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })).totalRepayable, total24)
  const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1, where: { reference: { equals: `LOAN-LNL-${run}` } } })).docs[0]
  const j = (await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, limit: 5, where: { transaction: { equals: tx.id } } })).docs
  assert.equal(j.length, 1); assert.equal(j[0].source, 'loan-disbursement-legacy')
  const line = (code: string, side: 'debit' | 'credit') => (j[0].lines ?? []).filter(x => x.code === code).reduce((t, x) => t + (x[side] ?? 0), 0)
  assert.ok(total24 > 20_000)
  assert.equal(line('1200', 'debit'), total24); assert.equal(line('1990', 'credit'), 20_000); assert.equal(line('2300', 'credit'), total24 - 20_000)
  assert.equal((j[0].lines ?? []).some(x => x.code === '2010'), false, 'the customer must not be credited again')
  const rec = await reconcile(payload)
  assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
})

await check('a cash code paid at an ATM is booked to ATM cash, one paid at the counter to the vault', async () => {
  const mk = async (ref: string) => payload.create({ collection: 'cash-out-codes', overrideAccess: true, depth: 0, data: { reference: ref, account: a.id, owner: alice.id, amount: 2_000, codeHash: hashCashCode(payload, ref, '12345678'), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), status: 'ready' } as never })
  const atmCode = await mk(`CCA-${run}`), counterCode = await mk(`CCB-${run}`)
  // Without the ATM's payout record the redemption is refused: the record must commit with the debit.
  await assert.rejects(money.collectCashCode(payload, { id: atmCode.id, code: '12345678', atm: { location: 'ATM T-TEST', cassette: k20(1) } as never }), /did not provide its payout record/)
  const atmRecord = (posted: { reference: string }, req: unknown) => payload.create({ collection: 'atm-transactions', req: req as never, overrideAccess: true, depth: 0, data: { reference: `CCAT-${run}`, terminal: cashAtm.id, type: 'cash-code', status: 'authorized', account: a.id, owner: alice.id, amount: 2_000, notes: { 20: 1 }, ledgerReference: posted.reference } as never })
  await money.collectCashCode(payload, { id: atmCode.id, code: '12345678', atm: { location: 'ATM T-TEST', cassette: k20(1), record: atmRecord } })
  const rec = (await payload.find({ collection: 'atm-transactions', overrideAccess: true, where: { reference: { equals: `CCAT-${run}` } } })).docs[0]
  assert.equal(rec?.status, 'authorized'); assert.equal(rec?.ledgerReference, `WDR-CCA-${run}`)
  await payload.update({ collection: 'atm-transactions', id: rec.id, overrideAccess: true, data: { status: 'completed' } as never })
  await money.collectCashCode(payload, { id: counterCode.id, code: '12345678', staff: staffOf(ops1) })
  const contraOf = async (ref: string) => {
    const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1, where: { reference: { equals: `WDR-${ref}` } } })).docs[0]
    const j = (await allJournals()).find(x => String(x.transaction) === String(tx?.id))
    return j?.lines.find(l => (l.credit ?? 0) > 0)?.code
  }
  assert.equal(await contraOf(`CCA-${run}`), '1020')
  assert.equal(await contraOf(`CCB-${run}`), '1010')
})

await check('a cash-not-paid reversal returns cash to the account the original payout used', async () => {
  const { cashAccountOfPosting } = await import('../../src/lib/ledger')
  assert.equal(await cashAccountOfPosting(payload, undefined, `WDR-CCA-${run}`), '1020')
  assert.equal(await cashAccountOfPosting(payload, undefined, `WDR-CCB-${run}`), '1010')
  assert.equal(await cashAccountOfPosting(payload, undefined, 'WDR-does-not-exist'), '1900', 'a posting without a journal (before cut-over) must go to suspense')
  assert.equal(await cashAccountOfPosting(payload, undefined, null), '1900')
})

await check('the general ledger cut-over runs once only', async () => {
  const before = (await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs
  await ensureGeneralLedger(payload); await ensureGeneralLedger(payload)
  assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs, before)
  assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true, where: { reference: { equals: 'GL-CUTOVER' } } })).totalDocs, 1)
})

// ---- ATM cash management (Phase 6) ----
{
  const recOk = async () => { const rec = await reconcile(payload); assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; ')) }
  const glOf = async (code: string) => (await trialBalance(payload)).rows.find(r => r.code === code)?.balance ?? 0
  const atm = await mkAtm(`M${run}`)
  const record = (user: unknown, kind: string, notes: KwachaNotes, extra: object = {}) => payload.create({ collection: 'atm-cash-events', ...as(user), data: { atm: atm.id, kind, lines: linesFor(kind, notes), reason: 'CIT slip 4471', ...extra } as never })
  const decide = (user: unknown, id: number | string, data: object) => payload.update({ collection: 'atm-cash-events', id, ...as(user), data: data as never })
  const O1 = { ...ops1, collection: 'admins' }, O2 = { ...ops2, collection: 'admins' }, T = { ...teller, collection: 'admins' }

  await check('ATM cash cannot be typed into a terminal: not by staff and not by code without a ledger posting', async () => {
    // Staff: cash is a server-owned field, so it is dropped from the save (nothing written).
    await payload.update({ collection: 'atms', id: atm.id, ...asOps1(), data: { cassettes: await rowsWithNotes(atm.id, { 100: 500 }) } as never })
    assert.deepEqual(await cassetteOf(atm.id), { 20: 0, 50: 0, 100: 0 })
    // Code bypassing field access, without the ledger: refused outright.
    await denied(payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { cassettes: await rowsWithNotes(atm.id, { 100: 500 }) } as never }))
    await denied(payload.create({ collection: 'atms', overrideAccess: true, data: { terminalId: `X${run}`, displayName: 'x', location: { address: 'a', city: 'b' }, cassettes: [{ ...KWACHA_CASSETTES[3], notes: 10 }], newTerminalKey: 'y'.repeat(40) } as never }))
    assert.deepEqual(await cassetteOf(atm.id), { 20: 0, 50: 0, 100: 0 })
    // Saving the terminal with the cash unchanged (as the admin form does) is still allowed.
    await payload.update({ collection: 'atms', id: atm.id, ...asOps1(), data: { displayName: 'Test ATM, renamed', cassettes: await rowsWithNotes(atm.id, {}) } as never })
  })
  await check('tellers cannot record ATM cash events, and nobody can approve their own', async () => {
    await denied(record(T, 'load', { notes100: 10 }))
    const ev = await record(O1, 'load', { notes100: 10 })
    await denied(decide(O1, ev.id, { status: 'approved' }))
    await denied(decide(T, ev.id, { status: 'approved' }))
    assert.equal((await payload.findByID({ collection: 'atm-cash-events', id: ev.id, overrideAccess: true })).status, 'pending')
    assert.deepEqual(await cassetteOf(atm.id), { 20: 0, 50: 0, 100: 0 })
    await denied(decide(O2, ev.id, { status: 'rejected', decisionNote: '' }))
    await decide(O2, ev.id, { status: 'rejected', decisionNote: 'Wrong terminal on the slip' })
    await denied(decide(O2, ev.id, { status: 'approved' }))
    assert.deepEqual(await cassetteOf(atm.id), { 20: 0, 50: 0, 100: 0 })
  })
  await check('staff cannot set the status, approver or amounts of a cash event when recording it', async () => {
    const ev = await record(O1, 'load', { notes100: 1 }, { status: 'approved', decidedBy: ops2.id, differenceNgwee: 999, journalReference: 'JE-FAKE' })
    assert.equal(ev.status, 'pending'); assert.equal(ev.journalReference ?? null, null); assert.equal(ev.differenceNgwee ?? null, null)
    // Approving cannot change what was recorded: the cassette lines are locked after recording.
    const done = await decide(O2, ev.id, { status: 'approved', lines: [{ position: 'K100', notes: 900 }] })
    assert.deepEqual(done.lines?.map(l => [l.position, l.notes]), [['K100', 1]]); assert.deepEqual(await cassetteOf(atm.id), { 20: 0, 50: 0, 100: 1 })
    await cashEvent(atm.id, 'unload', { notes100: 1 })
    assert.deepEqual(await cassetteOf(atm.id), { 20: 0, 50: 0, 100: 0 })
  })
  await check('cash cannot be loaded into an ATM that is in service', async () => {
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'online' } as never })
    const ev = await record(O1, 'load', { notes100: 10 })
    await denied(decide(O2, ev.id, { status: 'approved' }))
    assert.equal((await payload.findByID({ collection: 'atm-cash-events', id: ev.id, overrideAccess: true })).status, 'pending')
    assert.deepEqual(await cassetteOf(atm.id), { 20: 0, 50: 0, 100: 0 })
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'maintenance' } as never })
  })
  await check('an approved load moves the notes and books vault (1010) to cash in ATMs (1020) in one balanced journal', async () => {
    const vault = await glOf('1010'), inAtms = await glOf('1020')
    const ev = await cashEvent(atm.id, 'load', { notes20: 50, notes50: 40, notes100: 30 })
    const value = (50 * 20 + 40 * 50 + 30 * 100) * 100
    assert.deepEqual(await cassetteOf(atm.id), { 20: 50, 50: 40, 100: 30 })
    assert.equal(ev.status, 'approved'); assert.equal(String((ev.decidedBy as { id?: unknown })?.id ?? ev.decidedBy), String(ops2.id))
    assert.equal(await glOf('1020'), inAtms + value); assert.equal(await glOf('1010'), vault - value)
    const j = (await allJournals()).find(x => x.reference === ev.journalReference)!
    assert.equal(j.lines.reduce((t, l) => t + (l.debit ?? 0), 0), j.lines.reduce((t, l) => t + (l.credit ?? 0), 0))
    await denied(decide(O2, ev.id, { status: 'approved' }))
    assert.deepEqual(await cassetteOf(atm.id), { 20: 50, 50: 40, 100: 30 })
    await recOk()
  })
  await check('an approved cash event that is retried is not booked twice, and its audit snapshot is kept', async () => {
    const { decideAtmCashEvent } = await import('../../src/lib/ledger')
    const ev = await record(O1, 'load', { notes20: 10 })
    const once = await decideAtmCashEvent(payload, undefined, { eventId: ev.id, decision: 'approved', decidedBy: ops2.id })
    const twice = await decideAtmCashEvent(payload, undefined, { eventId: ev.id, decision: 'approved', decidedBy: ops2.id })
    assert.equal(once.status, 'approved'); assert.equal(twice.journalReference, once.journalReference)
    const k20 = (snap: unknown) => (snap as { position: string; notes: number }[]).find(c => c.position === 'K20')?.notes
    assert.deepEqual(twice.beforeCassettes, once.beforeCassettes); assert.equal(k20(once.beforeCassettes), 50); assert.equal(k20(once.afterCassettes), 60)
    await assert.rejects(decideAtmCashEvent(payload, undefined, { eventId: ev.id, decision: 'rejected', decidedBy: ops2.id, note: 'too late' }), /already been decided/)
    await denied(decide(O2, ev.id, { status: 'approved' }))
    assert.deepEqual(await cassetteOf(atm.id), { 20: 60, 50: 40, 100: 30 })
    assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true, where: { reference: { equals: `JE-${ev.reference}` } } })).totalDocs, 1)
    await recOk()
  })
  await check('an approval that fails validation books nothing (decision note over 200 characters)', async () => {
    const ev = await record(O1, 'load', { notes100: 3 })
    await denied(decide(O2, ev.id, { status: 'approved', decisionNote: 'x'.repeat(201) }))
    assert.equal((await payload.findByID({ collection: 'atm-cash-events', id: ev.id, overrideAccess: true })).status, 'pending')
    assert.deepEqual(await cassetteOf(atm.id), { 20: 60, 50: 40, 100: 30 })
    await decide(O2, ev.id, { status: 'rejected', decisionNote: 'Recorded in error' })
  })
  await check('an approve and a reject racing on one event: exactly one decision, and the cash matches it', async () => {
    const ev = await record(O1, 'load', { notes50: 2 })
    const both = await Promise.allSettled([decide(O2, ev.id, { status: 'approved' }), decide(O2, ev.id, { status: 'rejected', decisionNote: 'Duplicate slip' })])
    const won = both.filter(r => r.status === 'fulfilled')
    assert.equal(won.length, 1)
    const final = await payload.findByID({ collection: 'atm-cash-events', id: ev.id, overrideAccess: true })
    // The stored decision is the one the winning request reported, not merely "not pending".
    assert.equal(final.status, (won[0] as PromiseFulfilledResult<{ status?: string | null }>).value.status)
    assert.ok(final.status === 'approved' || final.status === 'rejected')
    assert.deepEqual(await cassetteOf(atm.id), final.status === 'approved' ? { 20: 60, 50: 42, 100: 30 } : { 20: 60, 50: 40, 100: 30 })
    if (final.status === 'approved') await cashEvent(atm.id, 'unload', { notes50: 2 })
    await recOk()
  })
  await check('a count or unload waits until the ATM\'s unconfirmed payouts are settled; a commissioning ATM is refused', async () => {
    const pendingTx = await payload.create({ collection: 'atm-transactions', overrideAccess: true, depth: 0, data: { reference: `UC-${run}`, terminal: atm.id, type: 'withdrawal', status: 'unconfirmed', account: a.id, owner: alice.id, amount: 10_000, notes: { 100: 1 }, ledgerReference: `UC-WDR-${run}` } as never })
    for (const kind of ['count', 'unload'] as const) {
      const ev = await record(O1, kind, { notes20: 1 })
      await denied(decide(O2, ev.id, { status: 'approved' }))
      assert.equal((await payload.findByID({ collection: 'atm-cash-events', id: ev.id, overrideAccess: true })).status, 'pending')
      await decide(O2, ev.id, { status: 'rejected', decisionNote: 'Settle payouts first' })
    }
    await payload.update({ collection: 'atm-transactions', id: pendingTx.id, overrideAccess: true, data: { status: 'completed' } as never })
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'commissioning' } as never })
    const ev = await record(O1, 'load', { notes20: 1 })
    await denied(decide(O2, ev.id, { status: 'approved' }))
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'maintenance' } as never })
    await decide(O2, ev.id, { status: 'rejected', decisionNote: 'Was commissioning' })
    assert.deepEqual(await cassetteOf(atm.id), { 20: 60, 50: 40, 100: 30 })
  })
  await check('an unload cannot take more notes than the ATM holds', async () => {
    const ev = await record(O1, 'unload', { notes100: 31 })
    await denied(decide(O2, ev.id, { status: 'approved' }))
    assert.deepEqual(await cassetteOf(atm.id), { 20: 60, 50: 40, 100: 30 })
    await cashEvent(atm.id, 'unload', { notes100: 10 })
    assert.deepEqual(await cassetteOf(atm.id), { 20: 60, 50: 40, 100: 20 })
    await recOk()
  })
  await check('a cash count books a shortage and an overage to ATM cash differences (1960)', async () => {
    const diff = await glOf('1960')
    const short = await cashEvent(atm.id, 'count', { notes20: 59, notes50: 40, notes100: 20 })
    assert.equal(short.differenceNgwee, -2_000); assert.equal(await glOf('1960'), diff + 2_000)
    assert.deepEqual(await cassetteOf(atm.id), { 20: 59, 50: 40, 100: 20 })
    const over = await cashEvent(atm.id, 'count', { notes20: 59, notes50: 41, notes100: 20 })
    assert.equal(over.differenceNgwee, 5_000); assert.equal(await glOf('1960'), diff + 2_000 - 5_000)
    const even = await cashEvent(atm.id, 'count', { notes20: 59, notes50: 41, notes100: 20 })
    assert.equal(even.differenceNgwee, 0); assert.equal(even.journalReference ?? null, null)
    await recOk()
  })
  await check('cash in ATMs never changes without the notes: a posting to 1020 with no cassette change is refused', async () => {
    const before = await balance(a.id as number)
    await assert.rejects(postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `NC1-${run}`, payout: 'ATM T-1' }), /Cash in ATMs can only change together with the notes/)
    await assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 2_000, reason: 'no notes', contra: '1020' }), /Cash in ATMs can only change together with the notes|ATM cash postings are not reversed by adjustment/)
    await denied(postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `NC2-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 50: 1 }, direction: 'remove' } }))
    await denied(postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `NC3-${run}`, payout: 'cash', cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'remove' } }))
    assert.equal(await balance(a.id as number), before)
    assert.deepEqual(await cassetteOf(atm.id), { 20: 59, 50: 41, 100: 20 })
  })
  await check('an ATM withdrawal takes the notes and the money together, and fails whole when the notes are gone', async () => {
    const before = await balance(a.id as number)
    await postWithdrawal(payload, undefined, { accountId: a.id, amount: 10_000, reference: `AW1-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 100: 1 }, direction: 'remove' } })
    assert.equal(await balance(a.id as number), before - 10_000); assert.deepEqual(await cassetteOf(atm.id), { 20: 59, 50: 41, 100: 19 })
    await postDeposit(payload, undefined, { accountId: a.id, amount: 300_000, method: 'cash', externalReference: `AWD-${run}` })
    await denied(postWithdrawal(payload, undefined, { accountId: a.id, amount: 200_000, reference: `AW2-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 100: 20 }, direction: 'remove' } }))
    assert.equal(await balance(a.id as number), before - 10_000 + 300_000); assert.deepEqual(await cassetteOf(atm.id), { 20: 59, 50: 41, 100: 19 })
    await recOk()
  })
  await check('two withdrawals racing for the last notes: one is paid, the other refused, nothing goes negative', async () => {
    const lone = await mkAtm(`R${run}`)
    await cashEvent(lone.id, 'load', { notes100: 1 })
    const before = await balance(a.id as number)
    const both = await Promise.allSettled([1, 2].map(i => postWithdrawal(payload, undefined, { accountId: a.id, amount: 10_000, reference: `RC${i}-${run}`, payout: 'ATM R', cassette: { atmId: lone.id, notes: { 100: 1 }, direction: 'remove' } })))
    assert.equal(both.filter(r => r.status === 'fulfilled').length, 1)
    assert.equal(await balance(a.id as number), before - 10_000); assert.deepEqual(await cassetteOf(lone.id), { 20: 0, 50: 0, 100: 0 })
    await recOk()
  })
  await check('a count recorded before a later cash movement cannot be approved: it must be redone', async () => {
    const c0 = await cassetteOf(atm.id)
    const stale = await record(O1, 'count', { notes20: c0[20], notes50: c0[50], notes100: c0[100] })
    await cashEvent(atm.id, 'load', { notes20: 2 })
    await denied(decide(O2, stale.id, { status: 'approved' }))
    assert.equal((await payload.findByID({ collection: 'atm-cash-events', id: stale.id, overrideAccess: true })).status, 'pending')
    assert.deepEqual(await cassetteOf(atm.id), { ...c0, 20: c0[20] + 2 })
    await decide(O2, stale.id, { status: 'rejected', decisionNote: 'Stale count, recounted' })
    const fresh = await cashEvent(atm.id, 'count', { notes20: c0[20] + 2, notes50: c0[50], notes100: c0[100] })
    assert.equal(fresh.differenceNgwee, 0)
    await cashEvent(atm.id, 'unload', { notes20: 2 })
    assert.deepEqual(await cassetteOf(atm.id), c0)
    await recOk()
  })
  await check('a customer at the machine cannot move cash once the ATM is out of service, and the machine record commits with the money', async () => {
    const before = await balance(a.id as number), c0 = await cassetteOf(atm.id)
    const atMachine = (ref: string, then?: Parameters<typeof postWithdrawal>[2]['then']) => postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `${ref}-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'remove', atMachine: true }, then })
    // In maintenance (staff may be counting): a payout that passed the route's status check earlier is refused inside the posting.
    await assert.rejects(atMachine('MW'), /This machine is out of service/)
    assert.equal(await balance(a.id as number), before); assert.deepEqual(await cassetteOf(atm.id), c0)
    // In service: if the machine's own record cannot be written, the debit and the notes roll back with it.
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'online' } as never })
    await assert.rejects(atMachine('MW2', async () => { throw new Error('record failed') }), /record failed/)
    assert.equal(await balance(a.id as number), before); assert.deepEqual(await cassetteOf(atm.id), c0)
    const ok = await atMachine('MW3', (posted, req) => payload.create({ collection: 'atm-transactions', req: req as never, overrideAccess: true, depth: 0, data: { reference: `MW3T-${run}`, terminal: atm.id, type: 'withdrawal', status: 'authorized', account: a.id, owner: alice.id, amount: 2_000, notes: { 20: 1 }, ledgerReference: posted.reference } as never }))
    const row = (await payload.find({ collection: 'atm-transactions', overrideAccess: true, where: { ledgerReference: { equals: ok.reference } } })).docs[0]
    assert.equal(row?.status, 'authorized'); assert.equal(await balance(a.id as number), before - 2_000)
    await payload.update({ collection: 'atm-transactions', id: row.id, overrideAccess: true, data: { status: 'completed' } as never })
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'maintenance' } as never })
    await cashEvent(atm.id, 'load', { notes20: 1 })
    assert.deepEqual(await cassetteOf(atm.id), c0)
    await recOk()
  })
  await check('staff adjustments never move ATM cassette notes: ATM postings are corrected against suspense', async () => {
    const { postDeposit: dep } = await import('../../src/lib/ledger')
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'online' } as never })
    const before = await balance(a.id as number), c0 = await cassetteOf(atm.id)
    const d = await dep(payload, undefined, { accountId: a.id, amount: 10_000, method: 'atm', externalReference: `AD-${run}`, cassette: { atmId: atm.id, notes: { 50: 2 }, direction: 'add' } })
    await payload.create({ collection: 'atm-transactions', overrideAccess: true, depth: 0, data: { reference: `ADT-${run}`, terminal: atm.id, type: 'deposit', status: 'completed', account: a.id, owner: alice.id, amount: 10_000, notes: { 50: 2 }, ledgerReference: d.reference } as never })
    const c1 = await cassetteOf(atm.id)
    assert.deepEqual(c1, { ...c0, 50: c0[50] + 2 })
    // Reversing the deposit, in full or in part, would take notes from whatever the cassette holds now: refused.
    for (const amount of [10_000, 5_000]) await assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'debit', amount, reason: 'deposit reversed', relatedReference: d.reference }), /ATM cash postings are not reversed by adjustment/)
    // Reversing a paid payout would add notes nobody has confirmed: refused.
    const w = await postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `AWU-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'remove' } })
    await payload.create({ collection: 'atm-transactions', overrideAccess: true, depth: 0, data: { reference: `AWT-${run}`, terminal: atm.id, type: 'withdrawal', status: 'completed', account: a.id, owner: alice.id, amount: 2_000, notes: { 20: 1 }, ledgerReference: w.reference } as never })
    await assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 2_000, reason: 'cash found', relatedReference: w.reference }), /ATM cash postings are not reversed by adjustment/)
    const c2 = await cassetteOf(atm.id)
    assert.deepEqual(c2, { ...c1, 20: c1[20] - 1 }); assert.equal(await balance(a.id as number), before + 10_000 - 2_000)
    // The customer is corrected against suspense; the cassettes do not move.
    await postAdjustment(payload, undefined, { accountId: a.id, kind: 'adjustment', direction: 'debit', amount: 10_000, reason: 'deposit reversed: counterfeit notes', relatedReference: d.reference })
    await postAdjustment(payload, undefined, { accountId: a.id, kind: 'adjustment', direction: 'credit', amount: 2_000, reason: 'ATM payout disputed: refunded', relatedReference: w.reference })
    assert.deepEqual(await cassetteOf(atm.id), c2); assert.equal(await balance(a.id as number), before)
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'maintenance' } as never })
    await recOk()
  })
  await check('an ATM deposit is never refused after the machine took the notes, and makes a pending count stale', async () => {
    const { postDeposit: dep } = await import('../../src/lib/ledger')
    const before = await balance(a.id as number), c0 = await cassetteOf(atm.id)
    // Staff are counting (ATM in maintenance) when a deposit the machine already accepted arrives: it is credited,
    // and the count recorded before it can no longer be approved.
    const count = await record(O1, 'count', { notes20: c0[20], notes50: c0[50], notes100: c0[100] })
    await dep(payload, undefined, { accountId: a.id, amount: 5_000, method: 'atm', externalReference: `MD3-${run}`, cassette: { atmId: atm.id, notes: { 50: 1 }, direction: 'add' } })
    assert.equal(await balance(a.id as number), before + 5_000); assert.deepEqual(await cassetteOf(atm.id), { ...c0, 50: c0[50] + 1 })
    await assert.rejects(decide(O2, count.id, { status: 'approved' }), /moved since the count was recorded/)
    await decide(O2, count.id, { status: 'rejected', decisionNote: 'Deposit arrived during count' })
    await recOk()
  })
  await check('two counts of the same shortfall: after one is booked and cash moves, the other cannot book it again', async () => {
    const c0 = await cassetteOf(atm.id)
    const short = { notes20: c0[20] - 1, notes50: c0[50], notes100: c0[100] }
    const first = await record(O1, 'count', short), second = await record(O1, 'count', short)
    const booked = await decide(O2, first.id, { status: 'approved' })
    assert.equal(booked.differenceNgwee, -2_000)
    await cashEvent(atm.id, 'load', { notes20: 1 })
    assert.deepEqual(await cassetteOf(atm.id), c0)   // same quantities as when the second count was recorded...
    await assert.rejects(decide(O2, second.id, { status: 'approved' }), /moved since the count was recorded/)   // ...but cash moved
    await decide(O2, second.id, { status: 'rejected', decisionNote: 'Superseded' })
    await recOk()
  })
  await check('an unchanged ATM save after a ledger movement cannot write the old cash back', async () => {
    const stale = await payload.findByID({ collection: 'atms', id: atm.id, overrideAccess: true })
    await cashEvent(atm.id, 'load', { notes100: 1 })
    const now = await cassetteOf(atm.id)
    await payload.update({ collection: 'atms', id: atm.id, ...asOps1(), data: { displayName: 'Test ATM, edited', cassettes: await rowsWithNotes(atm.id, {}) } as never })
    // A form opened before the load and saved after it carries the old notes: the notes are dropped, nothing written.
    await payload.update({ collection: 'atms', id: atm.id, ...asOps1(), data: { displayName: 'stale form', cassettes: stale.cassettes } as never })
    assert.deepEqual(await cassetteOf(atm.id), now)
    // The same stale notes from code bypassing field access: refused outright.
    await denied(payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { cassettes: stale.cassettes } as never }))
    assert.deepEqual(await cassetteOf(atm.id), now)
    // Even trusted code without the ledger context cannot set cash or its revision.
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { displayName: 'Test ATM', cashRevision: 0 } as never })
    assert.notEqual((await payload.findByID({ collection: 'atms', id: atm.id, overrideAccess: true })).cashRevision, 0)
    await cashEvent(atm.id, 'unload', { notes100: 1 })
    await recOk()
  })
  await check('a heartbeat never brings an ATM out of maintenance, but does bring a commissioning ATM online', async () => {
    const { recordHeartbeat } = await import('../../src/lib/ledger')
    await recordHeartbeat(payload, atm.id, '1.2.3')
    const m = await payload.findByID({ collection: 'atms', id: atm.id, overrideAccess: true })
    assert.equal(m.status, 'maintenance'); assert.equal(m.applicationVersion, '1.2.3')
    const fresh = await mkAtm(`H${run}`)
    await payload.update({ collection: 'atms', id: fresh.id, overrideAccess: true, data: { status: 'commissioning' } as never })
    await recordHeartbeat(payload, fresh.id)
    assert.equal((await payload.findByID({ collection: 'atms', id: fresh.id, overrideAccess: true })).status, 'online')
  })
  await check('without the ATM cash opening on the ledger, no cassette can change (ATM cash services pause)', async () => {
    const { resetAtmCashOnLedgerForTests } = await import('../../src/lib/ledger')
    const { sql } = await import('@payloadcms/db-sqlite')
    const db = (payload.db as unknown as { drizzle: { run: (q: unknown) => Promise<unknown> } }).drizzle
    const before = await balance(a.id as number), c0 = await cassetteOf(atm.id)
    // Throwaway database only: hide the opening marker as if the opening had failed at start-up.
    await db.run(sql`UPDATE journal_entries SET reference = 'HIDDEN-ATM-CASH-CUTOVER' WHERE reference = 'ATM-CASH-CUTOVER'`)
    resetAtmCashOnLedgerForTests()
    try {
      const ev = await record(O1, 'load', { notes20: 1 })
      await assert.rejects(decide(O2, ev.id, { status: 'approved' }), /ATM cash is not on the ledger yet/)
      assert.equal((await payload.findByID({ collection: 'atm-cash-events', id: ev.id, overrideAccess: true })).status, 'pending')
      await assert.rejects(postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `NO-OPEN-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'remove' } }), /ATM cash is not on the ledger yet/)
      assert.equal(await balance(a.id as number), before); assert.deepEqual(await cassetteOf(atm.id), c0)
      await decide(O2, ev.id, { status: 'rejected', decisionNote: 'Opening missing' })
    } finally {
      await db.run(sql`UPDATE journal_entries SET reference = 'ATM-CASH-CUTOVER' WHERE reference = 'HIDDEN-ATM-CASH-CUTOVER'`)
    }
    await recOk()
  })
  await check('reversing a "cash not paid" refund never takes notes out of an ATM', async () => {
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'online' } as never })
    const before = await balance(a.id as number), c0 = await cassetteOf(atm.id)
    const w = await postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `NP-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'remove' } })
    await payload.create({ collection: 'atm-transactions', overrideAccess: true, depth: 0, data: { reference: `NPT-${run}`, terminal: atm.id, type: 'withdrawal', status: 'reversed', account: a.id, owner: alice.id, amount: 2_000, notes: { 20: 1 }, ledgerReference: w.reference } as never })
    const refund = await postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 2_000, reason: 'ATM cash was not paid out', contra: '1020', relatedReference: w.reference, cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'add' } })
    assert.deepEqual(await cassetteOf(atm.id), c0); assert.equal(await balance(a.id as number), before)
    // The same refund again (a retry, or the machine and staff settling at once): refused, nothing doubled.
    const again = () => postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 2_000, reason: 'ATM cash was not paid out', contra: '1020', relatedReference: w.reference, cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'add' } })
    const raced = await Promise.allSettled([again(), again()])
    assert.equal(raced.filter(r => r.status === 'fulfilled').length, 0)
    assert.ok(raced.every(r => r.status === 'rejected' && /already been refunded/.test(String((r.reason as Error).message))))
    assert.deepEqual(await cassetteOf(atm.id), c0); assert.equal(await balance(a.id as number), before)
    await assert.rejects(postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'debit', amount: 2_000, reason: 'refund in error', relatedReference: refund.reference }), /ATM cash postings are not reversed by adjustment/)
    // A refund that committed while its settlement record did not (the machine's status write failed): staff settling
    // "cash not paid" completes it with the existing refund, with no second credit and no second note return.
    const w2 = await postWithdrawal(payload, undefined, { accountId: a.id, amount: 2_000, reference: `NP2-${run}`, payout: 'ATM T-1', cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'remove' } })
    const t2 = await payload.create({ collection: 'atm-transactions', overrideAccess: true, depth: 0, data: { reference: `NP2T-${run}`, terminal: atm.id, type: 'withdrawal', status: 'unconfirmed', account: a.id, owner: alice.id, amount: 2_000, notes: { 20: 1 }, ledgerReference: w2.reference } as never })
    await postAdjustment(payload, undefined, { accountId: a.id, kind: 'reversal', direction: 'credit', amount: 2_000, reason: 'ATM did not pay out', contra: '1020', relatedReference: w2.reference, cassette: { atmId: atm.id, notes: { 20: 1 }, direction: 'add' } })
    assert.equal((await payload.findByID({ collection: 'atm-transactions', id: t2.id, overrideAccess: true })).status, 'unconfirmed')
    await payload.update({ collection: 'atm-transactions', id: t2.id, ...asOps1(), data: { resolution: 'cash-not-paid', resolutionNote: 'Cassette count and camera checked' } as never })
    assert.equal((await payload.findByID({ collection: 'atm-transactions', id: t2.id, overrideAccess: true })).status, 'reversed')
    assert.deepEqual(await cassetteOf(atm.id), c0); assert.equal(await balance(a.id as number), before)
    assert.deepEqual(await cassetteOf(atm.id), c0); assert.equal(await balance(a.id as number), before)
    await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'maintenance' } as never })
    await recOk()
  })
  await check('the ATM cash cut-over runs once only', async () => {
    const { ensureAtmCashOpening } = await import('../../src/lib/ledger')
    const before = (await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs
    await ensureAtmCashOpening(payload); await ensureAtmCashOpening(payload)
    assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs, before)
    assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true, where: { reference: { equals: 'ATM-CASH-CUTOVER' } } })).totalDocs, 1)
    await recOk()
  })
}

// ---- Cards and holds (Phase 7) ----
{
  const { authorizeCardPayment, captureCardPayment, reverseCardAuthorization, refundCardPayment } = await import('../../src/lib/card-auth')
  const { availableBalance, heldAmount, heldAmountFor, postDeposit: dep } = await import('../../src/lib/ledger')
  const { mockAdapter, signMockMessage, activeCardNetwork } = await import('../../src/lib/card-network')
  const recOk = async () => { const rec = await reconcile(payload); assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; ')) }
  const glOf = async (code: string) => (await trialBalance(payload)).rows.find(r => r.code === code)?.balance ?? 0
  const carol = await mkUser('cardholder-c'), dave = await mkUser('cardholder-d')
  const ca = await mkAccount(carol.id as number, 871), da = await mkAccount(dave.id as number, 872)
  await dep(payload, undefined, { accountId: ca.id, amount: 100_000, method: 'cash', externalReference: `CF-${run}` })
  await dep(payload, undefined, { accountId: da.id, amount: 50_000, method: 'cash', externalReference: `DF-${run}` })
  const mkCard = (owner: unknown, account: unknown, token: string, extra: object = {}) => payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRD${token}`, owner, account, status: 'active', processorRef: token, last4: '4242', expiry: '12/30', ...extra } as never })
  const card = await mkCard(carol.id, ca.id, `tok_c_${run}`), daveCard = await mkCard(dave.id, da.id, `tok_d_${run}`)
  let n = 0
  const ref = () => `NET-${run}-${++n}`
  const auth = (amount: number, extra: Partial<Parameters<typeof authorizeCardPayment>[1]> = {}) => authorizeCardPayment(payload, { networkReference: ref(), cardToken: card.processorRef!, amount, currency: 'ZMW', merchant: { name: 'Shoprite Manda Hill', category: '5411', country: 'ZM' }, channel: 'pos', adapter: 'test', ...extra })

  await check('a card authorisation holds funds: available balance falls, the balance does not, and nothing else can spend them', async () => {
    const r = await auth(30_000)
    assert.equal(r.approved, true)
    assert.equal(await balance(ca.id as number), 100_000); assert.equal(await heldAmount(payload, undefined, ca.id), 30_000); assert.equal(await availableBalance(payload, undefined, ca.id), 70_000)
    await assert.rejects(postWithdrawal(payload, undefined, { accountId: ca.id, amount: 80_000, reference: `HW-${run}`, payout: 'cash' }), /reserved for pending payments/)
    await assert.rejects(postTransfer(payload, { fromAccountNumber: ca.accountNumber!, toAccountNumber: da.accountNumber!, amount: 70_001, narrative: 'test', idempotencyKey: `HT-${run}`, ownerId: carol.id }), /reserved for pending payments|Insufficient/)
    assert.equal(await balance(ca.id as number), 100_000)
    await reverseCardAuthorization(payload, { networkReference: r.networkReference })
    assert.equal(await availableBalance(payload, undefined, ca.id), 100_000)
  })
  await check('card controls and limits decline without holding anything', async () => {
    const before = await heldAmount(payload, undefined, ca.id)
    const expect = async (p: Promise<{ approved: boolean; code: string }>, code: string) => { const r = await p; assert.equal(r.approved, false); assert.equal(r.code, code) }
    await expect(auth(1_000, { cardToken: 'tok_nobody_123' }), 'unknown_card')
    await expect(auth(1_000, { currency: 'USD' }), 'currency_not_supported')
    await expect(auth(1_000, { channel: 'atm' }), 'atm_not_supported')
    await expect(auth(1_000, { merchant: { name: 'Amazon', country: 'US' } }), 'international_disabled')
    await expect(auth(500_000), 'insufficient_funds')
    await payload.update({ collection: 'cards', id: card.id, overrideAccess: true, data: { onlineEnabled: false, contactlessEnabled: false, dailyLimit: 5_000 } as never })
    await expect(auth(1_000, { channel: 'online' }), 'online_disabled')
    await expect(auth(1_000, { channel: 'contactless' }), 'contactless_disabled')
    await expect(auth(6_000), 'daily_limit')
    await payload.update({ collection: 'cards', id: card.id, overrideAccess: true, data: { status: 'blocked' } as never })
    await expect(auth(1_000), 'card_not_active')
    await payload.update({ collection: 'cards', id: card.id, overrideAccess: true, data: { status: 'active', onlineEnabled: true, contactlessEnabled: true, dailyLimit: null } as never })
    assert.equal(await heldAmount(payload, undefined, ca.id), before)
    const declined = await payload.count({ collection: 'card-transactions', overrideAccess: true, where: { and: [{ card: { equals: card.id } }, { status: { equals: 'declined' } }] } })
    assert.ok(declined.totalDocs >= 8)
  })
  await check('a repeated authorisation message returns the first answer and holds once', async () => {
    const networkReference = ref()
    const msg = { networkReference, cardToken: card.processorRef!, amount: 2_000, currency: 'ZMW', merchant: { name: 'Pick n Pay', country: 'ZM' }, channel: 'pos' as const, adapter: 'test' }
    const [x, y] = await Promise.all([authorizeCardPayment(payload, msg), authorizeCardPayment(payload, msg)])
    assert.deepEqual(x, y)
    assert.equal((await payload.count({ collection: 'holds', overrideAccess: true, where: { sourceReference: { equals: networkReference } } })).totalDocs, 1)
    await reverseCardAuthorization(payload, { networkReference })
  })
  await check('a capture posts once, spends only its hold, frees any remainder, and books customer deposits to card settlement (2400)', async () => {
    const settle = await glOf('2400'), deposits = await glOf('2010')
    const r = await auth(10_000)
    await assert.rejects(captureCardPayment(payload, { networkReference: r.networkReference, amount: 10_001 }), /more than the amount authorised/)
    const c = await captureCardPayment(payload, { networkReference: r.networkReference, amount: 8_000 })
    assert.equal(c.captured, true)
    assert.equal(await balance(ca.id as number), 92_000); assert.equal(await heldAmount(payload, undefined, ca.id), 0)
    assert.equal(await glOf('2400'), settle + 8_000); assert.equal(await glOf('2010'), deposits - 8_000)
    const again = await captureCardPayment(payload, { networkReference: r.networkReference, amount: 8_000 })
    assert.equal(again.ledgerReference, c.ledgerReference); assert.equal(await balance(ca.id as number), 92_000)
    await assert.rejects(captureCardPayment(payload, { networkReference: r.networkReference, amount: 1_000 }), /already been captured/)
    await assert.rejects(reverseCardAuthorization(payload, { networkReference: r.networkReference }), /send a refund instead/)
    const postedTx = (await payload.find({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: c.ledgerReference } } })).docs[0]
    const j = (await allJournals()).find(x => String(x.transaction) === String(postedTx.id))!
    assert.equal(j.lines.reduce((t, l) => t + (l.debit ?? 0), 0), j.lines.reduce((t, l) => t + (l.credit ?? 0), 0))
    assert.deepEqual(j.lines.map(l => [l.code, l.debit ?? 0, l.credit ?? 0]).sort(), [['2010', 8_000, 0], ['2400', 0, 8_000]].sort())
    await recOk()
  })
  await check('refunds credit the customer from card settlement, can never exceed the capture, and repeat safely', async () => {
    const r = await auth(6_000)
    await captureCardPayment(payload, { networkReference: r.networkReference, amount: 6_000 })
    const bal = await balance(ca.id as number), settle = await glOf('2400')
    const r1 = ref()
    await refundCardPayment(payload, { networkReference: r1, originalReference: r.networkReference, amount: 4_000, adapter: 'test' })
    await refundCardPayment(payload, { networkReference: r1, originalReference: r.networkReference, amount: 4_000, adapter: 'test' })
    assert.equal(await balance(ca.id as number), bal + 4_000); assert.equal(await glOf('2400'), settle - 4_000)
    await assert.rejects(refundCardPayment(payload, { networkReference: r1, originalReference: r.networkReference, amount: 1_000, adapter: 'test' }), /different message/)
    await assert.rejects(refundCardPayment(payload, { networkReference: ref(), originalReference: r.networkReference, amount: 2_001, adapter: 'test' }), /more than the card payment/)
    await refundCardPayment(payload, { networkReference: ref(), originalReference: r.networkReference, amount: 2_000, adapter: 'test' })
    const original = (await payload.find({ collection: 'card-transactions', overrideAccess: true, where: { networkReference: { equals: r.networkReference } } })).docs[0]
    assert.equal(original.status, 'refunded'); assert.equal(original.refundedAmount, 6_000)
    const u = await auth(1_000)
    await assert.rejects(refundCardPayment(payload, { networkReference: ref(), originalReference: u.networkReference, amount: 1_000, adapter: 'test' }), /Only a captured card payment/)
    await reverseCardAuthorization(payload, { networkReference: u.networkReference })
    await recOk()
  })
  await check('an expired hold frees the funds, and a late capture is refused and reversed', async () => {
    const r = await auth(5_000)
    const tx = (await payload.find({ collection: 'card-transactions', overrideAccess: true, where: { networkReference: { equals: r.networkReference } } })).docs[0]
    const holdId = typeof tx.hold === 'object' ? tx.hold!.id : tx.hold!
    await payload.update({ collection: 'holds', id: holdId, overrideAccess: true, data: { expiresAt: new Date(Date.now() - 1000).toISOString() } as never })
    assert.equal(await heldAmount(payload, undefined, ca.id), 0)
    // A retried authorisation reports the expiry rather than "authorized".
    const replay = await authorizeCardPayment(payload, { networkReference: r.networkReference, cardToken: card.processorRef!, amount: 5_000, currency: 'ZMW', merchant: { name: 'Shoprite Manda Hill', category: '5411', country: 'ZM' }, channel: 'pos', adapter: 'test' })
    assert.equal(replay.approved, true); assert.equal(replay.status, 'expired')
    const bal = await balance(ca.id as number)
    const late = await captureCardPayment(payload, { networkReference: r.networkReference, amount: 5_000 })
    assert.equal(late.captured, false); assert.equal((late as { code?: string }).code, 'authorization_expired')
    // An identical late-capture retry replays the same outcome.
    const lateAgain = await captureCardPayment(payload, { networkReference: r.networkReference, amount: 5_000 })
    assert.equal(lateAgain.captured, false); assert.equal((lateAgain as { code?: string }).code, 'authorization_expired')
    assert.equal(await balance(ca.id as number), bal)
    assert.equal((await payload.findByID({ collection: 'holds', id: holdId, overrideAccess: true })).status, 'expired')
    assert.equal((await payload.findByID({ collection: 'card-transactions', id: tx.id, overrideAccess: true })).status, 'reversed')
  })
  await check('two authorisations racing for the last funds: one is approved, the other declined, nothing overspent', async () => {
    const available = await availableBalance(payload, undefined, da.id)
    const both = await Promise.all([1, 2].map(() => authorizeCardPayment(payload, { networkReference: ref(), cardToken: daveCard.processorRef!, amount: available, currency: 'ZMW', merchant: { name: 'Game', country: 'ZM' }, channel: 'pos', adapter: 'test' })))
    assert.equal(both.filter(r => r.approved).length, 1); assert.equal(both.find(r => !r.approved)?.code, 'insufficient_funds')
    assert.equal(await availableBalance(payload, undefined, da.id), 0)
    for (const r of both.filter(x => x.approved)) await reverseCardAuthorization(payload, { networkReference: r.networkReference })
  })
  await check('customers see only their own card transactions and holds, and nobody can write either through the API', async () => {
    const r = await auth(1_000)
    const asCarol = as({ ...carol, collection: 'users' }), asDave = as({ ...dave, collection: 'users' })
    assert.ok((await payload.find({ collection: 'card-transactions', ...asCarol, where: { networkReference: { equals: r.networkReference } } })).docs.length === 1)
    assert.equal((await payload.find({ collection: 'card-transactions', ...asDave, where: { networkReference: { equals: r.networkReference } } })).docs.length, 0)
    assert.equal((await payload.find({ collection: 'holds', ...asDave, where: { sourceReference: { equals: r.networkReference } } })).docs.length, 0)
    await denied(payload.create({ collection: 'holds', ...asCarol, data: { reference: 'x', account: ca.id, owner: carol.id, amount: 1, source: 'card', status: 'active', expiresAt: new Date().toISOString() } as never }))
    await denied(payload.create({ collection: 'card-transactions', ...asOps1(), data: { networkReference: 'x'.repeat(8), kind: 'purchase', amount: 1, status: 'captured' } as never }))
    const h = (await payload.find({ collection: 'holds', overrideAccess: true, where: { sourceReference: { equals: r.networkReference } } })).docs[0]
    await denied(payload.update({ collection: 'holds', id: h.id, ...asOps1(), data: { status: 'released' } as never }))
    await denied(payload.delete({ collection: 'holds', id: h.id, ...asOps1() }))
    await reverseCardAuthorization(payload, { networkReference: r.networkReference })
  })
  await check('a card token cannot be moved to another card or shared, and a reused network reference cannot borrow an approval', async () => {
    await denied(payload.update({ collection: 'cards', id: daveCard.id, ...asOps1(), data: { processorRef: card.processorRef } as never }))
    await denied(payload.update({ collection: 'cards', id: daveCard.id, overrideAccess: true, data: { processorRef: `tok_moved_${run}` } as never }))
    const spare = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDS${run}`, owner: dave.id, account: da.id, status: 'requested' } as never })
    await denied(payload.update({ collection: 'cards', id: spare.id, overrideAccess: true, data: { processorRef: card.processorRef } as never }))
    assert.equal((await payload.findByID({ collection: 'cards', id: daveCard.id, overrideAccess: true })).processorRef, daveCard.processorRef)
    const networkReference = ref()
    const first = await authorizeCardPayment(payload, { networkReference, cardToken: card.processorRef!, amount: 1_500, currency: 'ZMW', merchant: { name: 'Same', country: 'ZM' }, channel: 'pos', adapter: 'test' })
    assert.equal(first.approved, true)
    await assert.rejects(authorizeCardPayment(payload, { networkReference, cardToken: card.processorRef!, amount: 9_000, currency: 'ZMW', merchant: { name: 'Same', country: 'ZM' }, channel: 'pos', adapter: 'test' }), /already used for a different message/)
    await assert.rejects(authorizeCardPayment(payload, { networkReference, cardToken: daveCard.processorRef!, amount: 1_500, currency: 'ZMW', merchant: { name: 'Same', country: 'ZM' }, channel: 'pos', adapter: 'test' }), /already used for a different message/)
    assert.equal(await heldAmount(payload, undefined, da.id), 0)
    await reverseCardAuthorization(payload, { networkReference })
  })
  await check('token assignment is trimmed, atomic and unique even when two saves race; reused references must match every detail', async () => {
    const blankA = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDA${run}`, owner: dave.id, account: da.id, status: 'requested' } as never })
    const blankB = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDB${run}`, owner: dave.id, account: da.id, status: 'requested' } as never })
    // Padded: stored trimmed, and saving the same padded value again is accepted (it is the same token).
    await payload.update({ collection: 'cards', id: blankA.id, overrideAccess: true, data: { processorRef: `  tok_pad_${run}  ` } as never })
    assert.equal((await payload.findByID({ collection: 'cards', id: blankA.id, overrideAccess: true })).processorRef, `tok_pad_${run}`)
    await payload.update({ collection: 'cards', id: blankA.id, overrideAccess: true, data: { processorRef: ` tok_pad_${run} ` } as never })
    // A staff issuing save that is rejected (no last 4 digits or expiry, or a malformed one) claims no token.
    const issuing = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDI${run}`, owner: dave.id, account: da.id, status: 'requested' } as never })
    await denied(payload.update({ collection: 'cards', id: issuing.id, ...asOps1(), data: { status: 'issued', processorRef: `tok_issue_${run}` } as never }))
    await denied(payload.update({ collection: 'cards', id: issuing.id, ...asOps1(), data: { status: 'issued', processorRef: `tok_issue_${run}`, last4: '12', expiry: '12/30' } as never }))
    assert.equal((await payload.findByID({ collection: 'cards', id: issuing.id, overrideAccess: true })).processorRef ?? null, null)
    await payload.update({ collection: 'cards', id: issuing.id, ...asOps1(), data: { status: 'issued', processorRef: `tok_issue_fixed_${run}`, last4: '1234', expiry: '12/30' } as never })
    assert.equal((await payload.findByID({ collection: 'cards', id: issuing.id, overrideAccess: true })).processorRef, `tok_issue_fixed_${run}`)
    // Two saves give one card different tokens at once: exactly one wins, and it is the one stored.
    const two = await Promise.allSettled([`tok_r1_${run}`, `tok_r2_${run}`].map(t => payload.update({ collection: 'cards', id: blankB.id, overrideAccess: true, data: { processorRef: t } as never })))
    assert.equal(two.filter(r => r.status === 'fulfilled').length, 1)
    const winner = (two.find(r => r.status === 'fulfilled') as PromiseFulfilledResult<{ processorRef?: string | null }>).value.processorRef
    assert.equal((await payload.findByID({ collection: 'cards', id: blankB.id, overrideAccess: true })).processorRef, winner)
    // Two cards given the same token at once: at most one keeps it.
    const c1 = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDC${run}`, owner: dave.id, account: da.id, status: 'requested' } as never })
    const c2 = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDD${run}`, owner: dave.id, account: da.id, status: 'requested' } as never })
    await Promise.allSettled([c1, c2].map(c => payload.update({ collection: 'cards', id: c.id, overrideAccess: true, data: { processorRef: `tok_same_${run}` } as never })))
    assert.equal((await payload.count({ collection: 'cards', overrideAccess: true, where: { processorRef: { equals: `tok_same_${run}` } } })).totalDocs, 1)
    // A reused reference that differs in currency, channel or merchant is a different message.
    const msg = { networkReference: ref(), cardToken: card.processorRef!, amount: 1_200, currency: 'ZMW', merchant: { name: 'Exact', country: 'ZM' }, channel: 'pos' as const, adapter: 'test' }
    assert.equal((await authorizeCardPayment(payload, msg)).approved, true)
    assert.deepEqual(await authorizeCardPayment(payload, msg), await authorizeCardPayment(payload, msg))
    for (const change of [{ currency: 'USD' }, { channel: 'online' as const }, { merchant: { name: 'Exact', country: 'GB' } }, { merchant: { name: 'Other', country: 'ZM' } }, { merchant: { name: 'Exact', country: 'ZM', category: '5999' } }]) {
      await assert.rejects(authorizeCardPayment(payload, { ...msg, ...change }), /already used for a different message/)
    }
    await reverseCardAuthorization(payload, { networkReference: msg.networkReference })
    // An unknown-card decline replays as the same decline even after the token is bound to a card.
    const unknown = { ...msg, networkReference: ref(), cardToken: `tok_later_${run}` }
    assert.equal((await authorizeCardPayment(payload, unknown)).code, 'unknown_card')
    // ...but another unknown token reusing that reference is a different message.
    await assert.rejects(authorizeCardPayment(payload, { ...unknown, cardToken: `tok_other_${run}` }), /already used for a different message/)
    const late = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDL${run}`, owner: dave.id, account: da.id, status: 'active', processorRef: `tok_later_${run}` } as never })
    assert.equal((await authorizeCardPayment(payload, unknown)).code, 'unknown_card')
    assert.ok(late.id)
  })
  await check('a numeric merchant category is rejected; an empty token save cannot clear a token being claimed', async () => {
    const { validAuthorize } = await import('../../src/lib/card-auth')
    const good = { networkReference: 'NETREF-0001', cardToken: 'tok_abcdef', amount: 100, currency: 'ZMW', merchant: { name: 'M', country: 'ZM', category: '5411' }, channel: 'pos' as const, adapter: 'x' }
    assert.equal(validAuthorize(good), true)
    assert.equal(validAuthorize({ ...good, merchant: { ...good.merchant, category: 5411 as never } }), false)
    assert.equal(validAuthorize({ ...good, channel: ['online'] as never }), false)
    const blank = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDE${run}`, owner: dave.id, account: da.id, status: 'requested' } as never })
    await Promise.allSettled([
      payload.update({ collection: 'cards', id: blank.id, overrideAccess: true, data: { processorRef: `tok_keep_${run}` } as never }),
      payload.update({ collection: 'cards', id: blank.id, overrideAccess: true, data: { processorRef: '', deliveryNote: 'collect at branch' } as never }),
    ])
    assert.equal((await payload.findByID({ collection: 'cards', id: blank.id, overrideAccess: true })).processorRef, `tok_keep_${run}`)
  })
  await check('card purchases and refunds cannot be reversed by staff adjustment (no double credit around the refund cap)', async () => {
    const r = await auth(3_000)
    const c = await captureCardPayment(payload, { networkReference: r.networkReference, amount: 3_000 })
    await assert.rejects(postAdjustment(payload, undefined, { accountId: ca.id, kind: 'reversal', direction: 'credit', amount: 3_000, reason: 'chargeback', relatedReference: c.ledgerReference! }), /not reversed by adjustment/)
    const rf = await refundCardPayment(payload, { networkReference: ref(), originalReference: r.networkReference, amount: 3_000, adapter: 'test' })
    await assert.rejects(postAdjustment(payload, undefined, { accountId: ca.id, kind: 'reversal', direction: 'debit', amount: 3_000, reason: 'undo refund', relatedReference: rf.ledgerReference! }), /not reversed by adjustment/)
    await recOk()
  })
  await check('while payouts are paused new card authorisations are declined, but captures, reversals and refunds complete', async () => {
    const open = await auth(2_000), toReverse = await auth(1_000)
    process.env.PAYOUTS_PAUSED = 'true'
    try {
      const r = await auth(1_000)
      assert.equal(r.approved, false); assert.equal(r.code, 'service_paused')
      assert.equal((await captureCardPayment(payload, { networkReference: open.networkReference, amount: 2_000 })).captured, true)
      assert.equal((await reverseCardAuthorization(payload, { networkReference: toReverse.networkReference })).reversed, true)
      assert.equal((await refundCardPayment(payload, { networkReference: ref(), originalReference: open.networkReference, amount: 2_000, adapter: 'test' })).refunded, true)
    } finally { delete process.env.PAYOUTS_PAUSED }
    await recOk()
  })
  await check('the held total covers every page of holds (more than 200), and customers read only their own holds', async () => {
    const eve = await mkUser('cardholder-e'), ea = await mkAccount(eve.id as number, 873)
    await dep(payload, undefined, { accountId: ea.id, amount: 1_000_000, method: 'cash', externalReference: `EF-${run}` })
    const eveCard = await mkCard(eve.id, ea.id, `tok_e_${run}`, { dailyLimit: 10_000_000 })
    let expected = 0
    for (let i = 1; i <= 205; i++) {
      const r = await authorizeCardPayment(payload, { networkReference: ref(), cardToken: eveCard.processorRef!, amount: i, currency: 'ZMW', merchant: { name: 'Many', country: 'ZM' }, channel: 'pos', adapter: 'test' })
      assert.equal(r.approved, true); expected += i
    }
    assert.equal(await heldAmount(payload, undefined, ea.id), expected)
    assert.equal(await heldAmountFor(payload, { ...eve, collection: 'users' }, ea.id), expected)
    assert.equal(await heldAmountFor(payload, { ...carol, collection: 'users' }, ea.id), 0)
    assert.equal(await availableBalance(payload, undefined, ea.id), 1_000_000 - expected)
    await assert.rejects(postWithdrawal(payload, undefined, { accountId: ea.id, amount: 1_000_000 - expected + 1, reference: `EW-${run}`, payout: 'cash' }), /reserved for pending payments/)
  })
  await check('the mock card network adapter accepts only correctly signed, fresh messages, and never in production', async () => {
    const body = JSON.stringify({ networkReference: 'abc123456' })
    const now = Math.floor(Date.now() / 1000)
    const h = (ts: number, sig: string) => new Headers({ 'x-card-timestamp': String(ts), 'x-card-signature': sig })
    const prev = { ...process.env }
    try {
      // The suite also runs with NODE_ENV=production (CI builds the base database that way); the adapter is refused
      // there by design, so the signing checks run as in development and production is checked explicitly below.
      ;(process.env as Record<string, string>).NODE_ENV = 'test'
      delete process.env.CARD_NETWORK_WEBHOOK_SECRET
      assert.equal(mockAdapter.parse('reverse', body, h(now, 'a'.repeat(64))).ok, false)
      process.env.CARD_NETWORK_WEBHOOK_SECRET = 's'.repeat(40)
      const key = process.env.CARD_NETWORK_WEBHOOK_SECRET
      const good = signMockMessage(key, now, 'reverse', body)
      assert.equal(mockAdapter.parse('reverse', body, h(now, good)).ok, true)
      assert.equal(mockAdapter.parse('reverse', body + ' ', h(now, good)).ok, false)
      assert.equal(mockAdapter.parse('reverse', body, h(now - 600, signMockMessage(key, now - 600, 'reverse', body))).ok, false)
      assert.equal(mockAdapter.parse('reverse', body, h(now, signMockMessage('t'.repeat(40), now, 'reverse', body))).ok, false)
      assert.equal(mockAdapter.parse('steal', body, h(now, signMockMessage(key, now, 'steal', body))).ok, false)
      // A signed authorisation replayed to another operation (for example capture) is refused: the operation is signed.
      const authBody = JSON.stringify({ networkReference: 'abc123456', amount: 1000 })
      const authSig = signMockMessage(key, now, 'authorize', authBody)
      assert.equal(mockAdapter.parse('authorize', authBody, h(now, authSig)).ok, true)
      for (const op of ['capture', 'reverse', 'refund']) assert.equal(mockAdapter.parse(op, authBody, h(now, authSig)).ok, false)
      process.env.CARD_NETWORK = 'mock'
      assert.equal(activeCardNetwork()?.name, 'mock')
      ;(process.env as Record<string, string>).NODE_ENV = 'production'
      assert.equal(activeCardNetwork(), null)
    } finally {
      for (const k of ['CARD_NETWORK', 'CARD_NETWORK_WEBHOOK_SECRET', 'NODE_ENV']) { if (prev[k] === undefined) delete process.env[k]; else (process.env as Record<string, string>)[k] = prev[k]! }
    }
  })
  await check('ISO 8583 card messages (sandbox adapter): signed, card data refused, authorise/complete/refund/reverse through the same handlers, duplicates harmless, refused in production', async () => {
    const isoLib = await import('../../src/lib/iso8583')
    const { iso8583SandboxAdapter } = await import('../../src/lib/card-network')
    const { handleCardMessage } = await import('../../src/lib/card-network-handler')
    const prev = { CARD_NETWORK: process.env.CARD_NETWORK, CARD_NETWORK_WEBHOOK_SECRET: process.env.CARD_NETWORK_WEBHOOK_SECRET, NODE_ENV: process.env.NODE_ENV }
    const secret = `iso-secret-${run}`.padEnd(40, 'z')
    process.env.CARD_NETWORK_WEBHOOK_SECRET = secret
    try {
      const erin = await mkUser('iso-cardholder'), ea = await mkAccount(erin.id as number, 874)
      await dep(payload, undefined, { accountId: ea.id, amount: 80_000, method: 'cash', externalReference: `IF-${run}` })
      const isoCard = await mkCard(erin.id, ea.id, `tok_iso_${run}`)
      const send = async (msg: { mti: string; fields: Record<number, string> } | string, sign = true) => {
        const raw = typeof msg === 'string' ? msg : isoLib.encodeIso(msg), ts = Math.floor(Date.now() / 1000)
        const headers = new Headers({ 'x-card-timestamp': String(ts), 'x-card-signature': sign ? signMockMessage(secret, ts, 'iso8583', raw) : '0'.repeat(64) })
        const parsed = iso8583SandboxAdapter.parse('iso8583', raw, headers)
        if (!parsed.ok) return { status: parsed.status, error: parsed.error }
        const res = iso8583SandboxAdapter.reply!(parsed, await handleCardMessage(payload, parsed, 'iso8583-sandbox'))
        return { status: res.status, iso: isoLib.decodeIso(await res.text()) }
      }
      const rrn = (k: string) => `I${run}${k}`.slice(0, 12)
      const req = (mti: string, k: string, over: Record<number, string> = {}) => ({ mti, fields: { 3: '000000', 4: '000000020000', 7: '1219090000', 11: '000001', 22: '071', 32: '654321', 37: rrn(k), 41: 'POS00001', 43: 'Pick n Pay Arcades'.padEnd(25) + 'Lusaka'.padEnd(13) + 'ZM', 48: isoLib.writeTlv({ TK: isoCard.processorRef! }), 49: '967', ...over } })
      // Unsigned: refused before decoding. Card data: refused even when signed. Echo answered.
      assert.equal((await send(req('0100', 'A'), false)).status, 401)
      const withPan = '0100' + '4000000000000000' + '164111111111111111'
      const pan = await send(withPan)
      assert.equal(pan.status, 400); assert.match(pan.error!, /Card data fields are not accepted/)
      const echo = await send({ mti: '0800', fields: { 7: '1219090000', 11: '000009', 70: '301' } })
      assert.deepEqual([echo.iso!.mti, echo.iso!.fields[39]], ['0810', '00'])
      // Authorise K200: approved with an approval code, hold placed.
      const a1 = await send(req('0100', 'A'))
      assert.deepEqual([a1.iso!.mti, a1.iso!.fields[39], a1.iso!.fields[37]], ['0110', '00', rrn('A')])
      assert.match(a1.iso!.fields[38], /^[A-Z0-9]{6}$/)
      assert.equal(await heldAmount(payload, undefined, ea.id), 20_000)
      // Duplicate: same answer, one hold.
      assert.equal((await send(req('0100', 'A'))).iso!.fields[39], '00')
      assert.equal(await heldAmount(payload, undefined, ea.id), 20_000)
      // Too much: 51, nothing held.
      assert.equal((await send(req('0100', 'B', { 4: '000000500000' }))).iso!.fields[39], '51')
      // Unknown token: 14.
      assert.equal((await send(req('0100', 'C', { 48: isoLib.writeTlv({ TK: 'tok_nobody_iso' }) }))).iso!.fields[39], '14')
      // Completion for K150: debit posted, remainder freed.
      const c1 = await send({ mti: '0220', fields: { 3: '000000', 4: '000000015000', 11: '000002', 32: '654321', 37: rrn('A') } })
      assert.deepEqual([c1.iso!.mti, c1.iso!.fields[39]], ['0230', '00'])
      assert.equal(await balance(ea.id as number), 65_000); assert.equal(await heldAmount(payload, undefined, ea.id), 0)
      // Refund K50 of it, then a refund over the capture is refused.
      const r1 = await send({ mti: '0200', fields: { 3: '200000', 4: '000000005000', 11: '000003', 32: '654321', 37: rrn('R'), 48: isoLib.writeTlv({ OR: rrn('A') }) } })
      assert.deepEqual([r1.iso!.mti, r1.iso!.fields[39]], ['0210', '00'])
      assert.equal(await balance(ea.id as number), 70_000)
      const r2 = await send({ mti: '0200', fields: { 3: '200000', 4: '000000020000', 11: '000004', 32: '654321', 37: rrn('S'), 48: isoLib.writeTlv({ OR: rrn('A') }) } })
      assert.notEqual(r2.iso!.fields[39], '00')
      assert.equal(await balance(ea.id as number), 70_000)
      // Authorise then reverse: hold released.
      await send(req('0100', 'D', { 4: '000000001000' }))
      assert.equal(await heldAmount(payload, undefined, ea.id), 1_000)
      const v1 = await send({ mti: '0400', fields: { 3: '000000', 11: '000005', 32: '654321', 37: rrn('D') } })
      assert.deepEqual([v1.iso!.mti, v1.iso!.fields[39]], ['0410', '00'])
      assert.equal(await heldAmount(payload, undefined, ea.id), 0)
      // Completion for a message that never existed: not approved, nothing moves.
      const ghost = await send({ mti: '0220', fields: { 3: '000000', 4: '000000001000', 11: '000006', 32: '654321', 37: rrn('Z') } })
      assert.notEqual(ghost.iso!.fields[39], '00')
      assert.equal(await balance(ea.id as number), 70_000)
      await recOk()
      // Production refuses every sandbox adapter.
      // Sandbox adapters are on outside production only (the cut-over job runs this suite with NODE_ENV=production).
      process.env.CARD_NETWORK = 'iso8583-sandbox'
      ;(process.env as Record<string, string>).NODE_ENV = 'test'
      assert.equal(activeCardNetwork()?.name, 'iso8583-sandbox')
      ;(process.env as Record<string, string>).NODE_ENV = 'production'
      assert.equal(activeCardNetwork(), null)
    } finally {
      for (const k of ['CARD_NETWORK', 'CARD_NETWORK_WEBHOOK_SECRET', 'NODE_ENV'] as const) { if (prev[k] === undefined) delete process.env[k]; else (process.env as Record<string, string>)[k] = prev[k]! }
    }
  })
}

// ---- Holds on withdrawal requests and bill payments (Phase 8a) ----
{
  const { availableBalance, createHeldRequest, heldAmount, postDeposit: dep } = await import('../../src/lib/ledger')
  const recOk = async () => { const rec = await reconcile(payload); assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; ')) }
  const erin = await mkUser('payout-e'), fay = await mkUser('payout-f')
  const ea = await mkAccount(erin.id as number, 881), fa = await mkAccount(fay.id as number, 882)
  await dep(payload, undefined, { accountId: ea.id, amount: 100_000, method: 'cash', externalReference: `PH-E-${run}` })
  await dep(payload, undefined, { accountId: fa.id, amount: 10_000, method: 'cash', externalReference: `PH-F-${run}` })
  let n = 0
  const wd = (accountId: unknown, owner: unknown, amount: number) => createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: accountId as number, amount, reference: `PHW-${run}-${++n}`, data: { owner, payoutMethod: 'bank-account', payoutDetails: 'Test bank 000111' } })
  const bp = (accountId: unknown, owner: unknown, amount: number) => createHeldRequest(payload, { collection: 'bill-payments', accountId: accountId as number, amount, reference: `PHB-${run}-${++n}`, data: { owner, category: 'electricity', biller: 'Test power', customerReference: 'M-1' } })
  const setStatus = (collection: 'withdrawal-requests' | 'bill-payments', id: unknown, u: unknown, data: Record<string, unknown>) => data.status !== undefined ? decideAs(collection, id, u, data) : payload.update({ collection, id: id as number, ...as({ ...(u as object), collection: 'admins' }), data: data as never })
  const holdOf = async (collection: 'withdrawal-requests' | 'bill-payments', id: unknown) => {
    const doc = await payload.findByID({ collection, id: id as number, overrideAccess: true, depth: 0 })
    return payload.findByID({ collection: 'holds', id: doc.hold as number, overrideAccess: true, depth: 0 })
  }

  await check('a withdrawal request reserves its amount at once: available balance falls, the balance does not', async () => {
    const w = await wd(ea.id, erin.id, 30_000)
    const hold = await holdOf('withdrawal-requests', w.id)
    assert.equal(hold.status, 'active'); assert.equal(hold.source, 'withdrawal'); assert.equal(hold.amount, 30_000); assert.equal(hold.sourceReference, w.reference)
    assert.equal(await balance(ea.id as number), 100_000)
    assert.equal(await availableBalance(payload, undefined, ea.id), 70_000)
  })
  await check('reserved request funds cannot be spent by a transfer, a second request or a bill payment', async () => {
    await assert.rejects(postTransfer(payload, { fromAccountNumber: ea.accountNumber!, toAccountNumber: fa.accountNumber!, amount: 70_001, narrative: 'test', idempotencyKey: `PHT-${run}`, ownerId: erin.id as number }), /reserved for pending payments|Insufficient/)
    await denied(wd(ea.id, erin.id, 70_001))
    await denied(bp(ea.id, erin.id, 70_001))
    assert.equal(await balance(ea.id as number), 100_000)
  })
  await check('concurrent requests can never reserve more than the available balance', async () => {
    const before = await availableBalance(payload, undefined, fa.id)
    const tries = await Promise.allSettled([1, 2, 3, 4].map(() => wd(fa.id, fay.id, Math.floor(before * 0.6))))
    assert.equal(tries.filter(t => t.status === 'fulfilled').length, 1)
    assert.ok(await availableBalance(payload, undefined, fa.id) >= 0)
    assert.ok(await heldAmount(payload, undefined, fa.id) <= await balance(fa.id as number))
  })
  await check('paying a held withdrawal spends its hold: debited once, hold captured, available unchanged, ledger balanced', async () => {
    const w = await wd(ea.id, erin.id, 5_000)
    const balBefore = await balance(ea.id as number), availBefore = await availableBalance(payload, undefined, ea.id)
    await setStatus('withdrawal-requests', w.id, ops1, { status: 'approved' })
    await setStatus('withdrawal-requests', w.id, ops2, { status: 'paid' })
    assert.equal(await balance(ea.id as number), balBefore - 5_000)
    assert.equal(await availableBalance(payload, undefined, ea.id), availBefore, 'the reserved amount is what was spent')
    assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'captured')
    await setStatus('withdrawal-requests', w.id, ops2, { status: 'paid' }).catch(() => {})
    assert.equal(await balance(ea.id as number), balBefore - 5_000, 'paying again cannot debit twice')
    const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: `WDR-${w.reference}` } } })).docs
    assert.equal(tx.length, 1)
    const je = (await payload.find({ collection: 'journal-entries', overrideAccess: true, where: { transaction: { equals: tx[0].id } } })).docs[0]
    const lines = je.lines ?? []
    assert.equal(lines.reduce((t, l) => t + (l.debit ?? 0), 0), lines.reduce((t, l) => t + (l.credit ?? 0), 0))
    assert.ok(lines.some(l => l.code === '1030' && l.credit === 5_000), 'bank payout credits settlement bank (1030)')
    await recOk()
  })
  await check('a rejection that fails to save (note too long) keeps the funds reserved', async () => {
    const w = await wd(ea.id, erin.id, 1_100)
    await denied(setStatus('withdrawal-requests', w.id, ops1, { status: 'rejected', staffNote: 'x'.repeat(501) }))
    assert.equal((await payload.findByID({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true })).status, 'pending')
    assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'active')
    const p = await bp(ea.id, erin.id, 900)
    await denied(setStatus('bill-payments', p.id, ops1, { status: 'failed', staffNote: 'y'.repeat(501) }))
    assert.equal((await holdOf('bill-payments', p.id)).status, 'active')
    await setStatus('withdrawal-requests', w.id, ops1, { status: 'rejected', staffNote: 'Clean-up.' })
    await setStatus('bill-payments', p.id, ops1, { status: 'failed', staffNote: 'Clean-up.' })
    assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'released'); assert.equal((await holdOf('bill-payments', p.id)).status, 'released')
  })
  await check('two staff deciding the same request at once: only one decision wins, and the hold matches it', async () => {
    for (let round = 0; round < 3; round++) {
      const w = await wd(ea.id, erin.id, 1_000)
      const raced = await Promise.allSettled([setStatus('withdrawal-requests', w.id, ops1, { status: 'approved' }), setStatus('withdrawal-requests', w.id, ops2, { status: 'rejected', staffNote: 'Details did not match.' })])
      // Decisions run one after another under the ledger lock: approve-then-reject is a valid sequence, reject-then-
      // approve is refused. Either way the record and its hold agree.
      const doc = await payload.findByID({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true, depth: 0 })
      const ok = raced.filter(r => r.status === 'fulfilled').length
      assert.ok(ok >= 1, `round ${round}: a decision applied`)
      if (ok === 2) assert.equal(doc.status, 'rejected', `round ${round}: both applied only as approve then reject`)
      const hold = await holdOf('withdrawal-requests', w.id)
      assert.equal(hold.status, doc.status === 'rejected' ? 'released' : 'active', `round ${round}: ${doc.status} with hold ${hold.status}`)
      if (doc.status === 'approved') {
        // Pay and reject at once: never both; money moves only if "paid" won.
        const bal = await balance(ea.id as number)
        const second = await Promise.allSettled([setStatus('withdrawal-requests', w.id, ops2, { status: 'paid' }), setStatus('withdrawal-requests', w.id, ops1, { status: 'rejected', staffNote: 'Stopped at the last minute.' })])
        assert.equal(second.filter(r => r.status === 'fulfilled').length, 1)
        const after = await payload.findByID({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true, depth: 0 })
        assert.equal(await balance(ea.id as number), after.status === 'paid' ? bal - 1_000 : bal)
        assert.equal((await holdOf('withdrawal-requests', w.id)).status, after.status === 'paid' ? 'captured' : 'released')
      }
    }
    await recOk()
  })
  await check('rejecting a held withdrawal releases its funds and moves no money', async () => {
    const w = await wd(ea.id, erin.id, 7_000)
    const balBefore = await balance(ea.id as number), availBefore = await availableBalance(payload, undefined, ea.id)
    await denied(setStatus('withdrawal-requests', w.id, ops1, { status: 'rejected' }))
    assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'active', 'a refused rejection (no note) keeps the hold')
    await setStatus('withdrawal-requests', w.id, ops1, { status: 'rejected', staffNote: 'Payout details could not be verified.' })
    assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'released')
    assert.equal(await balance(ea.id as number), balBefore)
    assert.equal(await availableBalance(payload, undefined, ea.id), availBefore + 7_000)
    await recOk()
  })
  await check('a held bill payment: paid spends its hold, failed releases it', async () => {
    const p1 = await bp(ea.id, erin.id, 2_500), p2 = await bp(ea.id, erin.id, 1_500)
    const balBefore = await balance(ea.id as number), availBefore = await availableBalance(payload, undefined, ea.id)
    await setStatus('bill-payments', p1.id, ops1, { status: 'approved' }); await setStatus('bill-payments', p1.id, ops2, { status: 'paid' })
    await setStatus('bill-payments', p2.id, ops1, { status: 'failed', staffNote: 'Biller rejected the meter number.' })
    assert.equal((await holdOf('bill-payments', p1.id)).status, 'captured'); assert.equal((await holdOf('bill-payments', p2.id)).status, 'released')
    assert.equal(await balance(ea.id as number), balBefore - 2_500)
    assert.equal(await availableBalance(payload, undefined, ea.id), availBefore + 1_500)
    await recOk()
  })
  await check('customers and staff cannot create, change or remove a request hold through the API', async () => {
    const w = await wd(ea.id, erin.id, 1_000)
    const hold = await holdOf('withdrawal-requests', w.id)
    await denied(payload.update({ collection: 'holds', id: hold.id, ...asOps1(), data: { status: 'released' } as never }))
    await denied(payload.delete({ collection: 'holds', id: hold.id, ...asOps1() }))
    await denied(payload.create({ collection: 'holds', ...as({ ...erin, collection: 'users' }), data: { reference: `X-${run}`, account: ea.id, owner: erin.id, amount: 1, source: 'withdrawal', status: 'active', expiresAt: new Date(Date.now() + 86_400_000).toISOString() } as never }))
    // The request's link to its hold is server-owned: staff cannot repoint it to a different hold.
    await setStatus('withdrawal-requests', w.id, ops1, { hold: null, staffNote: 'note' }).catch(() => {})
    assert.equal(String((await payload.findByID({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true, depth: 0 })).hold), String(hold.id))
    await setStatus('withdrawal-requests', w.id, ops1, { status: 'rejected', staffNote: 'Test clean-up.' })
  })
  await check('a request whose hold has expired is paid only from the available balance', async () => {
    const w = await wd(fa.id, fay.id, 1_000)
    const hold = await holdOf('withdrawal-requests', w.id)
    await payload.update({ collection: 'holds', id: hold.id, overrideAccess: true, data: { expiresAt: new Date(Date.now() - 1000).toISOString() } as never })
    const bal = await balance(fa.id as number)
    await setStatus('withdrawal-requests', w.id, ops1, { status: 'approved' }); await setStatus('withdrawal-requests', w.id, ops2, { status: 'paid' })
    assert.equal(await balance(fa.id as number), bal - 1_000)
    assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'expired', 'an expired hold is not captured; the payout closes it')
    await recOk()
  })
  await check('a withdrawal paid while the account is reserved elsewhere still cannot overdraw available funds (no hold)', async () => {
    // A request from before holds existed has none: paying it must still respect every other hold.
    const legacy = await payload.create({ collection: 'withdrawal-requests', overrideAccess: true, data: { reference: `PHL-${run}`, account: ea.id, owner: erin.id, amount: await availableBalance(payload, undefined, ea.id) + 1, payoutMethod: 'bank-account', payoutDetails: 'Test bank 123', status: 'pending' } as never })
    await setStatus('withdrawal-requests', legacy.id, ops1, { status: 'approved' })
    const bal = await balance(ea.id as number)
    await denied(setStatus('withdrawal-requests', legacy.id, ops2, { status: 'paid' }))
    assert.equal(await balance(ea.id as number), bal)
  })
  await check('payouts paused: a held request is not paid, but it can still be rejected (releasing its funds)', async () => {
    const w = await wd(ea.id, erin.id, 900)
    await setStatus('withdrawal-requests', w.id, ops1, { status: 'approved' })
    process.env.PAYOUTS_PAUSED = 'true'
    try {
      await assert.rejects(setStatus('withdrawal-requests', w.id, ops2, { status: 'paid' }), /paused/)
      assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'active')
      await setStatus('withdrawal-requests', w.id, ops2, { status: 'rejected', staffNote: 'Payouts paused for maintenance.' })
      assert.equal((await holdOf('withdrawal-requests', w.id)).status, 'released')
    } finally { delete process.env.PAYOUTS_PAUSED }
  })
}

// ---- Payment gateway: EFT and mobile money (Phase 8b) ----
{
  const gw = await import('../../src/lib/payment-gateway')
  const { postDeposit: dep } = await import('../../src/lib/ledger')
  const recOk = async () => { const rec = await reconcile(payload); assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; ')) }
  const glOf = async (code: string) => (await trialBalance(payload)).rows.find(r => r.code === code)?.balance ?? 0
  const gina = await mkUser('gateway-g')
  const ga = await mkAccount(gina.id as number, 891)
  await dep(payload, undefined, { accountId: ga.id, amount: 20_000, method: 'cash', externalReference: `GW-SEED-${run}` })
  let n = 0
  const pref = () => `PRV-${run}-${++n}`
  const credit = (extra: Partial<Parameters<typeof gw.receiveCredit>[1]> = {}) => gw.receiveCredit(payload, { rail: 'eft', providerReference: pref(), accountNumber: ga.accountNumber!, amount: 5_000, currency: 'ZMW', payerName: 'Test Payer', narrative: 'Salary', adapter: 'test', ...extra })
  const journalOf = async (reference: string) => {
    const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: reference } } })).docs
    assert.equal(tx.length, 1, `one posting for ${reference}`)
    return (await payload.find({ collection: 'journal-entries', overrideAccess: true, where: { transaction: { equals: tx[0].id } } })).docs[0].lines ?? []
  }

  await check('an EFT credit for a known account is posted once against the settlement bank (1030), and a repeat changes nothing', async () => {
    const before = await balance(ga.id as number), bank = await glOf('1030')
    const ref = pref()
    const first = await credit({ providerReference: ref })
    assert.equal(first.status, 'posted'); assert.equal(first.repeated, false)
    const again = await credit({ providerReference: ref })
    assert.equal(again.status, 'posted'); assert.equal(again.repeated, true)
    assert.equal(await balance(ga.id as number), before + 5_000)
    assert.equal(await glOf('1030'), bank + 5_000)
    const lines = await journalOf(`GW-eft-${ref}`)
    assert.ok(lines.some(l => l.code === '1030' && l.debit === 5_000) && lines.some(l => l.code === '2010' && l.credit === 5_000))
    await recOk()
  })
  await check('a provider reference reused with different content is refused', async () => {
    const ref = pref()
    await credit({ providerReference: ref })
    await denied(credit({ providerReference: ref, amount: 9_999 }))
    await denied(credit({ providerReference: ref, accountNumber: b.accountNumber! }))
  })
  await check('concurrent copies of one credit post it exactly once', async () => {
    const before = await balance(ga.id as number), ref = pref()
    const tries = await Promise.allSettled([1, 2, 3, 4].map(() => credit({ providerReference: ref })))
    assert.ok(tries.every(t => t.status === 'fulfilled'))
    assert.equal(await balance(ga.id as number), before + 5_000)
  })
  await check('a mobile-money credit posts against mobile money (1040)', async () => {
    const ref = pref()
    await credit({ rail: 'mobile-money', providerReference: ref, amount: 1_200 })
    const lines = await journalOf(`GW-mobile-money-${ref}`)
    assert.ok(lines.some(l => l.code === '1040' && l.debit === 1_200))
    await recOk()
  })
  await check('money for an unknown or frozen account goes to suspense (1900) and credits no customer', async () => {
    const suspense = await glOf('1900'), bank = await glOf('1030'), gBal = await balance(ga.id as number)
    const r1 = await credit({ accountNumber: '1099999999999' })
    assert.equal(r1.status, 'unmatched')
    const frozenOwner = await mkUser('gateway-frozen')
    const fz = await mkAccount(frozenOwner.id as number, 892)
    await payload.update({ collection: 'accounts', id: fz.id, overrideAccess: true, data: { status: 'frozen' } as never })
    const r2 = await credit({ accountNumber: fz.accountNumber!, amount: 700 })
    assert.equal(r2.status, 'unmatched')
    assert.equal(await balance(fz.id as number), 0); assert.equal(await balance(ga.id as number), gBal)
    assert.equal(await glOf('1900'), suspense - 5_700, 'suspense (a liability-side credit) holds the money')
    assert.equal(await glOf('1030'), bank + 5_700)
    await recOk()
  })
  await check('nobody can create or change a gateway message, and customers and support staff cannot read them', async () => {
    const data = { reference: `x:${run}`, rail: 'eft', kind: 'credit', providerReference: 'X-123456', fingerprint: 'x', status: 'posted', amount: 1 } as never
    await denied(payload.create({ collection: 'gateway-messages', ...asOps1(), data }))
    await denied(payload.create({ collection: 'gateway-messages', ...as({ ...gina, collection: 'users' }), data }))
    const one = (await payload.find({ collection: 'gateway-messages', overrideAccess: true, limit: 1 })).docs[0]
    await denied(payload.update({ collection: 'gateway-messages', id: one.id, ...asOps1(), data: { amount: 999_999 } as never }))
    await denied(payload.delete({ collection: 'gateway-messages', id: one.id, ...asOps1() }))
    await denied(payload.find({ collection: 'gateway-messages', ...as({ ...gina, collection: 'users' }) }))
    await denied(payload.find({ collection: 'gateway-messages', ...as({ ...support, collection: 'admins' }) }))
    assert.ok((await payload.find({ collection: 'gateway-messages', ...asOps1() })).docs.length > 0, 'operations can read them')
  })

  // Payout results for a released withdrawal.
  const paidWithdrawal = async (method: 'bank-account' | 'mobile-money', amount: number, account: { id: unknown } = ga, owner: unknown = gina.id) => {
    const w = await payload.create({ collection: 'withdrawal-requests', overrideAccess: true, data: { reference: `GWD-${run}-${++n}`, account: account.id, owner, amount, payoutMethod: method, payoutDetails: 'Test 000111222', status: 'pending' } as never })
    await decideAs('withdrawal-requests', w.id, ops1, { status: 'approved' })
    await decideAs('withdrawal-requests', w.id, ops2, { status: 'paid' })
    return w
  }
  const result = (reference: string, outcome: 'settled' | 'returned', extra: Partial<Parameters<typeof gw.receivePayoutResult>[1]> = {}) => gw.receivePayoutResult(payload, { rail: 'eft', providerReference: pref(), payoutReference: reference, result: outcome, reason: 'Account closed at receiving bank', adapter: 'test', ...extra })
  const statusOf = async (id: unknown) => (await payload.findByID({ collection: 'withdrawal-requests', id: id as number, overrideAccess: true, depth: 0 })).payoutStatus

  await check('a returned payout credits the customer back in full, once, mirroring the payout (1030)', async () => {
    const w = await paidWithdrawal('bank-account', 3_000)
    const before = await balance(ga.id as number), bank = await glOf('1030')
    const ref = pref()
    const r = await result(w.reference!, 'returned', { providerReference: ref })
    assert.equal(r.status, 'returned')
    assert.equal(await balance(ga.id as number), before + 3_000); assert.equal(await glOf('1030'), bank + 3_000)
    assert.equal(await statusOf(w.id), 'returned')
    assert.equal((await result(w.reference!, 'returned', { providerReference: ref })).repeated, true)
    await denied(result(w.reference!, 'returned'))
    await denied(result(w.reference!, 'settled'))
    assert.equal(await balance(ga.id as number), before + 3_000, 'no second credit')
    // Staff cannot reverse it again after the provider returned it.
    await denied(postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 3_000, reason: 'Duplicate return', relatedReference: `WDR-${w.reference}` }))
    assert.equal(await balance(ga.id as number), before + 3_000)
    await recOk()
  })
  await check('a provider return after staff already credited the payout back in full is recorded, with no second credit', async () => {
    const w = await paidWithdrawal('bank-account', 1_500)
    await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 1_500, reason: 'Payout failed', relatedReference: `WDR-${w.reference}` })
    const before = await balance(ga.id as number)
    const r = await result(w.reference!, 'returned')
    assert.equal(r.status, 'returned')
    assert.equal(await balance(ga.id as number), before)
    assert.equal(await statusOf(w.id), 'returned')
    await recOk()
  })
  await check('after a partial staff correction, a provider return credits back only the rest and restores 1030 in full, clearing suspense', async () => {
    const bank0 = await glOf('1030'), susp0 = await glOf('1900')
    const w = await paidWithdrawal('bank-account', 1_000)
    await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 300, reason: 'Fee taken by receiving bank refunded', relatedReference: `WDR-${w.reference}` })
    const before = await balance(ga.id as number)
    await result(w.reference!, 'returned')
    assert.equal(await balance(ga.id as number), before + 700)
    assert.equal(await glOf('1030'), bank0, 'the settlement bank is back where it was before the payout')
    assert.equal(await glOf('1900'), susp0, 'the suspense correction is cleared')
    await denied(postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 1, reason: 'One more', relatedReference: `WDR-${w.reference}` }))
    await recOk()
  })
  await check('a correction that was cancelled does not count as restored: the return credits the full payout', async () => {
    const bank0 = await glOf('1030'), susp0 = await glOf('1900')
    const w = await paidWithdrawal('bank-account', 1_000)
    const start = await balance(ga.id as number)
    const correction = await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 300, reason: 'Partial correction', relatedReference: `WDR-${w.reference}` })
    await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'debit', amount: 300, reason: 'Correction made in error', relatedReference: correction.reference })
    assert.equal(await balance(ga.id as number), start)
    await result(w.reference!, 'returned')
    assert.equal(await balance(ga.id as number), start + 1_000)
    assert.equal(await glOf('1030'), bank0); assert.equal(await glOf('1900'), susp0)
    await recOk()
  })
  await check('a three-level correction chain (correct, cancel, correct again) counts once: the return credits only the rest', async () => {
    const bank0 = await glOf('1030'), susp0 = await glOf('1900')
    const w = await paidWithdrawal('bank-account', 1_000)
    const start = await balance(ga.id as number)
    const c1 = await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 300, reason: 'Partial correction', relatedReference: `WDR-${w.reference}` })
    const k1 = await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'debit', amount: 300, reason: 'Cancelled in error', relatedReference: c1.reference })
    await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 300, reason: 'Cancellation undone', relatedReference: k1.reference })
    assert.equal(await balance(ga.id as number), start + 300)
    await result(w.reference!, 'returned')
    assert.equal(await balance(ga.id as number), start + 1_000, 'the customer ends with exactly the payout back')
    assert.equal(await glOf('1030'), bank0); assert.equal(await glOf('1900'), susp0)
    await recOk()
  })
  await check('a full mirrored correction cancelled against suspense: the return restores the customer and settles suspense, 1030 not overstated', async () => {
    const bank0 = await glOf('1030'), susp0 = await glOf('1900')
    const w = await paidWithdrawal('bank-account', 1_000)
    const start = await balance(ga.id as number)
    const full = await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 1_000, reason: 'Payout failed', relatedReference: `WDR-${w.reference}` })
    await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'adjustment', direction: 'debit', amount: 1_000, reason: 'Payout did go through after all', relatedReference: full.reference })
    assert.equal(await balance(ga.id as number), start)
    await result(w.reference!, 'returned')
    assert.equal(await balance(ga.id as number), start + 1_000)
    assert.equal(await glOf('1030'), bank0, '1030 is back where it was'); assert.equal(await glOf('1900'), susp0, 'suspense is settled')
    await recOk()
  })
  await check('correcting a cancellation is held to the original payout: it can never restore more than was paid out', async () => {
    const w = await paidWithdrawal('bank-account', 1_000)
    const start = await balance(ga.id as number)
    const c1 = await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 1_000, reason: 'Payout failed', relatedReference: `WDR-${w.reference}` })
    const k1 = await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'debit', amount: 1_000, reason: 'Payout went through after all', relatedReference: c1.reference })
    await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 1_000, reason: 'Payout failed after all', relatedReference: `WDR-${w.reference}` })
    // The cancellation itself still has 1,000 "left to reverse", but the original payout is fully restored already.
    await denied(postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 1_000, reason: 'Undo the cancellation', relatedReference: k1.reference }))
    assert.equal(await balance(ga.id as number), start + 1_000)
    await recOk()
  })
  await check('a payout returned to an approved (not active) account goes to suspense', async () => {
    const owner = await mkUser('gw-return-approved')
    const acct = await mkAccount(owner.id as number, 896)
    await dep(payload, undefined, { accountId: acct.id, amount: 700, method: 'cash', externalReference: `GW-R-approved-${run}` })
    const w = await paidWithdrawal('bank-account', 700, acct, owner.id)
    await payload.update({ collection: 'accounts', id: acct.id, overrideAccess: true, data: { status: 'approved' } as never })
    const susp = await glOf('1900')
    assert.equal((await result(w.reference!, 'returned')).status, 'returned')
    assert.equal(await balance(acct.id as number), 0); assert.equal(await glOf('1900'), susp - 700)
    await recOk()
  })
  await check('freeze, return, reactivate, then a staff correction: allocated from suspense, 1030 not counted twice', async () => {
    const bank0 = await glOf('1030'), susp0 = await glOf('1900')
    const w = await paidWithdrawal('bank-account', 500)
    const start = await balance(ga.id as number)
    await payload.update({ collection: 'accounts', id: ga.id, overrideAccess: true, data: { status: 'frozen' } as never })
    try { await result(w.reference!, 'returned') }
    finally { await payload.update({ collection: 'accounts', id: ga.id, overrideAccess: true, data: { status: 'active' } as never }) }
    assert.equal(await balance(ga.id as number), start)
    assert.equal(await glOf('1030'), bank0); assert.equal(await glOf('1900'), susp0 - 500)
    await postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount: 500, reason: 'Returned payout allocated after reactivation', relatedReference: `WDR-${w.reference}` })
    assert.equal(await balance(ga.id as number), start + 500)
    assert.equal(await glOf('1030'), bank0, '1030 is not restored a second time'); assert.equal(await glOf('1900'), susp0, 'suspense is allocated to the customer')
    await recOk()
  })
  await check('a payout returned to a frozen or closed account goes to suspense, and the account stays restricted', async () => {
    for (const [i, status] of (['frozen', 'closed'] as const).entries()) {
      // The payout empties the account (a closed account must be empty), then the provider returns it.
      const owner = await mkUser(`gw-return-${status}`)
      const acct = await mkAccount(owner.id as number, 893 + i)
      await dep(payload, undefined, { accountId: acct.id, amount: 500, method: 'cash', externalReference: `GW-R-${status}-${run}` })
      const w = await paidWithdrawal('bank-account', 500, acct, owner.id)
      await payload.update({ collection: 'accounts', id: acct.id, overrideAccess: true, data: { status } as never })
      const suspense = await glOf('1900')
      const r = await result(w.reference!, 'returned')
      assert.equal(r.status, 'returned')
      assert.equal(await balance(acct.id as number), 0, `no credit to a ${status} account`)
      assert.equal(await glOf('1900'), suspense - 500, 'the returned money is held in suspense')
      assert.equal((await payload.findByID({ collection: 'accounts', id: acct.id, overrideAccess: true })).status, status)
      assert.equal(await statusOf(w.id), 'returned')
    }
    await recOk()
  })
  await check('the report dates a payout by its release, not by later edits to the request', async () => {
    const w = await paidWithdrawal('bank-account', 450)
    const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: `WDR-${w.reference}` } } })).docs[0]
    // Released three days ago (throwaway database: the posting time is set directly), then a note edited today.
    const released = new Date(Date.now() - 3 * 86_400_000).toISOString()
    const { sql } = await import('@payloadcms/db-sqlite')
    await (payload.db as unknown as { drizzle: { run: (q: unknown) => Promise<unknown> } }).drizzle.run(sql`UPDATE transactions SET created_at = ${released} WHERE id = ${tx.id}`)
    await payload.update({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true, data: { staffNote: 'Customer called to confirm the account details.' } as never })
    const eft = (since: Date) => gw.gatewayReport(payload, since).then(r => r.find(x => x.rail === 'eft')!)
    const wide = await eft(new Date(Date.now() - 4 * 86_400_000))
    const overdue = wide.awaitingResult.find(p => p.reference === w.reference)
    assert.ok(overdue, 'released three days ago with no result: still overdue after the note edit')
    assert.equal(overdue!.paidAt, released, 'the release time is the posting time')
    const narrow = await eft(new Date(Date.now() - 86_400_000))
    assert.equal(wide.payoutsReleased.count - narrow.payoutsReleased.count >= 1, true, 'not counted in a period that starts after its release')
    assert.ok(!narrow.awaitingResult.some(p => p.reference === w.reference))
    await result(w.reference!, 'settled')
  })
  await check('staff reversals of one posting can never add up to more than the posting (partial corrections allowed)', async () => {
    const w = await paidWithdrawal('bank-account', 400)
    const rev = (amount: number) => postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount, reason: 'Payout failed', relatedReference: `WDR-${w.reference}` })
    const before = await balance(ga.id as number)
    const raced = await Promise.allSettled([rev(400), rev(400)])
    assert.equal(raced.filter(r => r.status === 'fulfilled').length, 1)
    assert.equal(await balance(ga.id as number), before + 400)
    const w2 = await paidWithdrawal('bank-account', 400)
    const rev2 = (amount: number) => postAdjustment(payload, undefined, { accountId: ga.id, kind: 'reversal', direction: 'credit', amount, reason: 'Partial correction', relatedReference: `WDR-${w2.reference}` })
    await rev2(100); await rev2(300)
    await denied(rev2(1))
    await recOk()
  })
  await check('settlement is recorded without moving money; a later return still credits back once', async () => {
    const w = await paidWithdrawal('mobile-money', 800)
    const before = await balance(ga.id as number)
    await result(w.reference!, 'settled', { rail: 'mobile-money' })
    assert.equal(await statusOf(w.id), 'settled'); assert.equal(await balance(ga.id as number), before)
    await denied(result(w.reference!, 'settled', { rail: 'mobile-money' }))
    await result(w.reference!, 'returned', { rail: 'mobile-money' })
    assert.equal(await balance(ga.id as number), before + 800)
    await recOk()
  })
  await check('payout results are refused for the wrong rail, an unreleased payout or an unknown reference', async () => {
    const w = await paidWithdrawal('bank-account', 600)
    await denied(result(w.reference!, 'returned', { rail: 'mobile-money' }))
    const pendingW = await payload.create({ collection: 'withdrawal-requests', overrideAccess: true, data: { reference: `GWP-${run}`, account: ga.id, owner: gina.id, amount: 600, payoutMethod: 'bank-account', payoutDetails: 'Test 000111222', status: 'pending' } as never })
    await denied(result(pendingW.reference!, 'returned'))
    await denied(result(`NOPE-${run}`, 'returned'))
  })
  await check('the gateway refuses to post when money services are off', async () => {
    const prev = process.env.BANKING_LIVE
    delete process.env.BANKING_LIVE
    try { await assert.rejects(credit(), (e: unknown) => (e as { status?: number }).status === 503) }
    finally { process.env.BANKING_LIVE = prev }
  })
  await check('the gateway report finds every credit and return on the ledger and every unmatched credit in suspense', async () => {
    const reports = await gw.gatewayReport(payload, new Date(Date.now() - 86_400_000))
    for (const r of reports) for (const c of r.checks) assert.ok(c.ok, `${r.rail}: ${c.name} (${c.detail})`)
    const eft = reports.find(r => r.rail === 'eft')!
    assert.ok(eft.creditsPosted.count >= 3 && eft.creditsUnmatched.count >= 2 && eft.payoutsReturned.count >= 1)
  })
  await check('the mock gateway adapter accepts only correctly signed, fresh messages for a known operation, and never in production', async () => {
    const body = JSON.stringify({ rail: 'eft', providerReference: 'abc123456' })
    const now = Math.floor(Date.now() / 1000)
    const h = (ts: number, sig: string) => new Headers({ 'x-gateway-timestamp': String(ts), 'x-gateway-signature': sig })
    const prev = { ...process.env }
    try {
      ;(process.env as Record<string, string>).NODE_ENV = 'test'
      delete process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET
      assert.equal(gw.mockGatewayAdapter.parse('credit', body, h(now, 'a'.repeat(64))).ok, false)
      process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET = 'g'.repeat(40)
      const key = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET
      assert.equal(gw.mockGatewayAdapter.parse('credit', body, h(now, gw.signGatewayMessage(key, now, 'credit', body))).ok, true)
      assert.equal(gw.mockGatewayAdapter.parse('credit', body + ' ', h(now, gw.signGatewayMessage(key, now, 'credit', body))).ok, false)
      assert.equal(gw.mockGatewayAdapter.parse('payout-result', body, h(now, gw.signGatewayMessage(key, now, 'credit', body))).ok, false, 'a credit signature cannot be replayed as a payout result')
      assert.equal(gw.mockGatewayAdapter.parse('credit', body, h(now - 600, gw.signGatewayMessage(key, now - 600, 'credit', body))).ok, false)
      assert.equal(gw.mockGatewayAdapter.parse('transfer', body, h(now, gw.signGatewayMessage(key, now, 'transfer', body))).ok, false)
      process.env.PAYMENT_GATEWAY = 'mock'
      assert.equal(gw.activeGateway()?.name, 'mock')
      ;(process.env as Record<string, string>).NODE_ENV = 'production'
      assert.equal(gw.activeGateway(), null)
    } finally {
      for (const k of ['PAYMENT_GATEWAY', 'PAYMENT_GATEWAY_WEBHOOK_SECRET', 'NODE_ENV']) { if (prev[k] === undefined) delete process.env[k]; else (process.env as Record<string, string>)[k] = prev[k]! }
    }
  })
  await check('message validation rejects bad rails, references, amounts and currencies', async () => {
    const ok = { rail: 'eft', providerReference: 'REF-123456', accountNumber: '1012345678', amount: 100, currency: 'ZMW', adapter: 'x' } as const
    assert.equal(gw.validCredit(ok), true)
    for (const bad of [{ rail: 'swift' }, { providerReference: 'x' }, { amount: 0 }, { amount: 1.5 }, { amount: 2_000_000_000 }, { currency: 'USD' }, { accountNumber: '12ab' }, { payerName: 'x'.repeat(121) }]) assert.equal(gw.validCredit({ ...ok, ...bad } as never), false, JSON.stringify(bad))
    assert.equal(gw.validPayoutResult({ rail: 'eft', providerReference: 'REF-123456', payoutReference: 'WD-1234', result: 'refunded', adapter: 'x' } as never), false)
  })
}

// ---- Compliance: KYC levels, sanctions screening, structuring, audit (Phase 8c) ----
{
  const comp = await import('../../src/lib/compliance')
  const { complianceCsv, csvCell } = await import('../../src/lib/compliance-export')
  const { createHeldRequest, postDeposit: dep } = await import('../../src/lib/ledger')
  const { authorizeCardPayment } = await import('../../src/lib/card-auth')
  const officer = await mkAdmin('compliance', 'officer'), officer2 = await mkAdmin('compliance', 'officer2')
  const asOfficer = () => as({ ...officer, collection: 'admins' })
  const hana = await mkUser('kyc-h'), ivan = await mkUser('kyc-i')
  const ha = await mkAccount(hana.id as number, 901), ia = await mkAccount(ivan.id as number, 903)
  const ha2 = await payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mkAccountNumber(902), owner: hana.id, status: 'approved', type: 'Savings' } as never })
  await dep(payload, undefined, { accountId: ha.id, amount: 1_000_000, method: 'cash', externalReference: `KYC-H-${run}` })
  await dep(payload, undefined, { accountId: ha2.id, amount: 1_000, method: 'cash', externalReference: `KYC-H2-${run}` })
  await dep(payload, undefined, { accountId: ia.id, amount: 1_000_000, method: 'cash', externalReference: `KYC-I-${run}` })
  let n = 0
  const send = (from: typeof ha, to: typeof ia, amount: number, owner: unknown) => postTransfer(payload, { fromAccountNumber: from.accountNumber!, toAccountNumber: to.accountNumber!, amount, narrative: 'test', idempotencyKey: `KYC-${run}-${++n}`.padEnd(36, '0').slice(0, 36).replace(/[^0-9a-f-]/gi, 'a'), ownerId: owner as number })
  const setLevel = (u: unknown, level: string, who: unknown) => decisions.setKycLevel(payload, staffOf(who), { userId: u as number, level })
  const levelOf = async (u: unknown) => (await payload.findByID({ collection: 'users', id: u as number, overrideAccess: true, depth: 0 }))
  // Saved beneficiaries remove the new-recipient cap, so only KYC limits decide.
  await payload.create({ collection: 'beneficiaries', overrideAccess: true, data: { owner: hana.id, name: 'Ivan', kind: 'manshya', accountNumber: ia.accountNumber, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() } as never })

  await check('new customers start at the standard KYC level; only compliance can change it, and the change is logged', async () => {
    assert.equal((await levelOf(hana.id)).kycLevel, 'standard')
    await setLevel(hana.id, 'enhanced', ops1).catch(() => {})
    assert.equal((await levelOf(hana.id)).kycLevel, 'standard', 'operations cannot change a KYC level')
    await payload.update({ collection: 'users', id: hana.id, ...as({ ...hana, collection: 'users' }), context: { accountMutation: true }, data: { kycLevel: 'enhanced' } as never }).catch(() => {})
    assert.equal((await levelOf(hana.id)).kycLevel, 'standard', 'a customer cannot raise their own level')
    await setLevel(hana.id, 'basic', officer)
    const u = await levelOf(hana.id)
    assert.equal(u.kycLevel, 'basic'); assert.equal(String(u.kycReviewedBy), String(officer.id)); assert.ok(u.kycReviewedAt)
    const log = await payload.find({ collection: 'compliance-log', overrideAccess: true, where: { and: [{ kind: { equals: 'kyc-level' } }, { user: { equals: hana.id } }] } })
    assert.equal(log.docs.length, 1); assert.match(log.docs[0].detail, /standard -> basic/)
  })
  await check('basic level: one payment over the per-payment limit is refused, money in and own-account moves are not', async () => {
    const before = await balance(ha.id as number)
    await denied(send(ha, ia, 100_001, hana.id))
    await denied(createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: ha.id as number, amount: 100_001, reference: `KYCW-${run}`, data: { owner: hana.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } }))
    assert.equal(await balance(ha.id as number), before)
    await send(ia, ha, 150_000, ivan.id)
    await send(ha, ha2, 150_000, hana.id)
    await send(ha2, ha, 150_000, hana.id)
    assert.equal(await balance(ha.id as number), before + 150_000)
  })
  await check('basic level: the daily limit counts transfers, requests, bill payments and card holds across all accounts', async () => {
    await send(ha, ia, 90_000, hana.id)
    await createHeldRequest(payload, { collection: 'bill-payments', accountId: ha.id as number, amount: 60_000, reference: `KYCB-${run}`, data: { owner: hana.id, category: 'other', biller: 'Test', customerReference: 'R-1' } })
    assert.equal(await comp.outflowToday(payload, undefined, hana.id as number), 150_000)
    await denied(send(ha, ia, 50_001, hana.id))
    await denied(createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: ha2.id as number, amount: 50_001, reference: `KYCW2-${run}`, data: { owner: hana.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } }))
    const card = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDKYC${run}`, owner: hana.id, account: ha.id, status: 'active', processorRef: `tok_k_${run}`, last4: '1111', expiry: '12/30' } as never })
    const declined = await authorizeCardPayment(payload, { networkReference: `KYC-NET-${run}-1`, cardToken: card.processorRef!, amount: 50_001, currency: 'ZMW', merchant: { name: 'Shop', country: 'ZM' }, channel: 'pos', adapter: 'test' })
    assert.equal(declined.approved, false); assert.equal(declined.code, 'kyc_limit')
    await send(ha, ia, 50_000, hana.id)
    assert.equal(await comp.outflowToday(payload, undefined, hana.id as number), 200_000)
  })
  await check('enhanced level raises the limits', async () => {
    await setLevel(hana.id, 'enhanced', officer)
    await send(ha, ia, 1_500_000 > (await balance(ha.id as number)) ? 300_000 : 1_500_000, hana.id)
  })
  await check('concurrent outflows cannot both use the same daily headroom', async () => {
    await setLevel(ivan.id, 'basic', officer)
    const used = await comp.outflowToday(payload, undefined, ivan.id as number)
    const room = 200_000 - used
    assert.ok(room > 0, `ivan has ${room} headroom`)
    const share = Math.floor(room * 0.6)
    const tries = await Promise.allSettled([1, 2, 3].map(i => createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: ia.id as number, amount: share, reference: `KYCR-${run}-${i}`, data: { owner: ivan.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } })))
    assert.equal(tries.filter(t => t.status === 'fulfilled').length, 1)
    assert.ok(await comp.outflowToday(payload, undefined, ivan.id as number) <= 200_000)
  })
  await check('name matching: word order, accents and case do not matter; a single listed word must be the whole name', async () => {
    assert.equal(comp.namesMatch('John Mwale Banda', 'BANDA, John'), true)
    assert.equal(comp.namesMatch('Chileshé Mwaba', 'chileshe mwaba'), true)
    assert.equal(comp.namesMatch('John Phiri', 'John Banda'), false)
    assert.equal(comp.namesMatch('John Phiri', 'John'), false)
    assert.equal(comp.namesMatch('Madonna', 'madonna'), true)
  })
  const listed = await mkUser('listed-person')
  await payload.update({ collection: 'users', id: listed.id, overrideAccess: true, data: { name: 'Kalaba Test Mutale' } as never })
  const la = await mkAccount(listed.id as number, 904)
  await dep(payload, undefined, { accountId: la.id, amount: 100_000, method: 'cash', externalReference: `LIST-${run}` })
  let hitId: number | string = 0
  await check('only compliance maintains the sanctions list; a new entry screens existing customers and opens a match', async () => {
    const data = { name: `Mutale Kalaba`, aliases: 'K. T. Mutale', listSource: 'Test list ref 001' } as never
    await denied(payload.create({ collection: 'sanctions-entries', ...asOps1(), data }))
    await denied(payload.create({ collection: 'sanctions-entries', ...as({ ...listed, collection: 'users' }), data }))
    await payload.create({ collection: 'sanctions-entries', ...asOfficer(), data })
    const hits = await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { user: { equals: listed.id } } })
    assert.equal(hits.docs.length, 1); assert.equal(hits.docs[0].status, 'open')
    hitId = hits.docs[0].id
    await denied(payload.delete({ collection: 'sanctions-entries', id: hits.docs[0].entry as number, ...asOfficer() }))
  })
  await check('an open match blocks every outflow (transfer, request, card, cash code check) but money still comes in', async () => {
    const before = await balance(la.id as number)
    await denied(send(la, ia, 1_000, listed.id))
    await denied(createHeldRequest(payload, { collection: 'bill-payments', accountId: la.id as number, amount: 1_000, reference: `HITB-${run}`, data: { owner: listed.id, category: 'other', biller: 'Test', customerReference: 'R-1' } }))
    const card = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDHIT${run}`, owner: listed.id, account: la.id, status: 'active', processorRef: `tok_l_${run}`, last4: '2222', expiry: '12/30' } as never })
    const declined = await authorizeCardPayment(payload, { networkReference: `KYC-NET-${run}-2`, cardToken: card.processorRef!, amount: 100, currency: 'ZMW', merchant: { name: 'Shop', country: 'ZM' }, channel: 'pos', adapter: 'test' })
    assert.equal(declined.code, 'compliance_review')
    assert.equal((await comp.outflowRefusal(payload, undefined, listed.id as number, 100))?.code, 'compliance_review')
    await send(ia, la, 2_000, ivan.id)
    assert.equal(await balance(la.id as number), before + 2_000)
  })
  await check('deciding a match needs compliance and a note; it is decided once, and the decision is logged', async () => {
    await denied(decisions.decideScreeningHit(payload, staffOf(ops1), { id: hitId, decision: 'clear', note: 'Checked the date of birth and NRC' }))
    await denied(decisions.decideScreeningHit(payload, staffOf(officer), { id: hitId, decision: 'clear', note: '' }))
    await denied(payload.create({ collection: 'screening-hits', ...asOfficer(), data: { user: listed.id, screenedName: 'x', listedName: 'y', status: 'open' } as never }))
    await decisions.decideScreeningHit(payload, staffOf(officer), { id: hitId, decision: 'clear', note: 'Different person: date of birth and NRC do not match the listing.' })
    const hit = await payload.findByID({ collection: 'screening-hits', id: hitId, overrideAccess: true, depth: 0 })
    assert.equal(String(hit.decidedBy), String(officer.id))
    await denied(decisions.decideScreeningHit(payload, staffOf(officer2), { id: hitId, decision: 'confirm', note: 'Changing my mind after the fact' }))
    assert.equal((await payload.find({ collection: 'compliance-log', overrideAccess: true, where: { and: [{ kind: { equals: 'hit-decision' } }, { user: { equals: listed.id } }] } })).docs.length, 1)
    await send(la, ia, 1_000, listed.id)
  })
  await check('a cleared match is not reopened for the same name; a new customer with a listed name is matched at sign-up', async () => {
    const { screenCustomer } = comp
    assert.equal(await screenCustomer(payload, undefined, listed.id as number), 0)
    const newcomer = await payload.create({ collection: 'users', overrideAccess: true, data: { email: `newcomer-${run}@test.local`, password: 'Test-pass-123456!', name: 'Kalaba Mutale' } as never })
    assert.equal((await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { and: [{ user: { equals: newcomer.id } }, { status: { equals: 'open' } }] } })).docs.length, 1)
  })
  await check('three outflows in a day just under the large-amount threshold raise a structuring flag', async () => {
    const large = riskLimitsTest()
    const jo = await mkUser('structurer')
    const ja = await mkAccount(jo.id as number, 905)
    await dep(payload, undefined, { accountId: ja.id, amount: large * 4, method: 'cash', externalReference: `STR-${run}` })
    await setLevel(jo.id, 'enhanced', officer)
    await payload.create({ collection: 'beneficiaries', overrideAccess: true, data: { owner: jo.id, name: 'Ivan', kind: 'manshya', accountNumber: ia.accountNumber, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() } as never })
    const just = large - 100
    await send(ja, ia, just, jo.id); await send(ja, ia, just, jo.id)
    assert.equal((await payload.find({ collection: 'risk-flags', overrideAccess: true, where: { and: [{ account: { equals: ja.id } }, { rule: { equals: 'structuring' } }] } })).docs.length, 0)
    await createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: ja.id as number, amount: just, reference: `STRW-${run}`, data: { owner: jo.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } })
    assert.equal((await payload.find({ collection: 'risk-flags', overrideAccess: true, where: { and: [{ account: { equals: ja.id } }, { rule: { equals: 'structuring' } }] } })).docs.length, 1)
  })
  await check('non-Latin names are matched (Cyrillic, Chinese)', async () => {
    assert.equal(comp.namesMatch('Иван Петров', 'Петров Иван'), true)
    assert.equal(comp.namesMatch('李明', '李明'), true)
    assert.equal(comp.namesMatch('Иван Петров', 'Иван Сидоров'), false)
  })
  await check('the outflow check screens live: a list entry that skipped screening still blocks, and opens a match', async () => {
    const ola = await mkUser('live-screen')
    await payload.update({ collection: 'users', id: ola.id, overrideAccess: true, data: { name: 'Bwalya Zulu Test' } as never })
    const oa = await mkAccount(ola.id as number, 906)
    await dep(payload, undefined, { accountId: oa.id, amount: 50_000, method: 'cash', externalReference: `LIVE-${run}` })
    // Inserted directly, as if the entry's screening hook had failed: no match exists yet.
    const { sql } = await import('@payloadcms/db-sqlite')
    await (payload.db as unknown as { drizzle: { run: (q: unknown) => Promise<unknown> } }).drizzle.run(sql`INSERT INTO sanctions_entries (name, list_source, active, updated_at, created_at) VALUES ('Zulu Bwalya', 'Test list ref 002', 1, ${new Date().toISOString()}, ${new Date().toISOString()})`)
    assert.equal((await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { user: { equals: ola.id } } })).docs.length, 0)
    await denied(send(oa, ia, 1_000, ola.id))
    // The match is recorded right after the refused transaction ends.
    let hits = 0
    for (let i = 0; i < 40 && hits === 0; i++) { await new Promise(r => setTimeout(r, 50)); hits = (await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { and: [{ user: { equals: ola.id } }, { status: { equals: 'open' } }] } })).docs.length }
    assert.equal(hits, 1)
    await denied(send(oa, ia, 1_000, ola.id))
  })
  await check('a confirmed match keeps blocking; a decided note cannot be changed; two officers cannot both decide', async () => {
    const pat = await mkUser('confirmed-hit')
    await payload.update({ collection: 'users', id: pat.id, overrideAccess: true, data: { name: 'Chanda Test Mwila' } as never })
    const pa = await mkAccount(pat.id as number, 907)
    await dep(payload, undefined, { accountId: pa.id, amount: 50_000, method: 'cash', externalReference: `CONF-${run}` })
    await payload.create({ collection: 'sanctions-entries', ...asOfficer(), data: { name: 'Mwila Chanda', listSource: 'Test list ref 003' } as never })
    const hit = (await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { user: { equals: pat.id } } })).docs[0]
    const raced = await Promise.allSettled([
      decisions.decideScreeningHit(payload, staffOf(officer), { id: hit.id, decision: 'confirm', note: 'Date of birth and NRC match the listing.' }),
      decisions.decideScreeningHit(payload, staffOf(officer2), { id: hit.id, decision: 'clear', note: 'Looks like a different person to me.' }),
    ])
    assert.equal(raced.filter(r => r.status === 'fulfilled').length, 1, 'exactly one decision wins')
    assert.equal((await payload.find({ collection: 'compliance-log', overrideAccess: true, where: { and: [{ kind: { equals: 'hit-decision' } }, { user: { equals: pat.id } }] } })).docs.length, 1, 'one decision event')
    const decided = await payload.findByID({ collection: 'screening-hits', id: hit.id, overrideAccess: true, depth: 0 })
    await denied(payload.update({ collection: 'screening-hits', id: hit.id, ...asOfficer(), data: { decisionNote: '' } as never }))
    if (decided.status === 'confirmed') await denied(send(pa, ia, 1_000, pat.id))
  })
  await check('changing a listed name or alias reopens a match that was cleared against the old name', async () => {
    const quinn = await mkUser('alias-change')
    await payload.update({ collection: 'users', id: quinn.id, overrideAccess: true, data: { name: 'Mulenga Test Phiri' } as never })
    const entry = await payload.create({ collection: 'sanctions-entries', ...asOfficer(), data: { name: 'Phiri Mulenga', listSource: 'Test list ref 004' } as never })
    const first = (await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { user: { equals: quinn.id } } })).docs[0]
    await decisions.decideScreeningHit(payload, staffOf(officer), { id: first.id, decision: 'clear', note: 'Different person: checked date of birth.' })
    await payload.update({ collection: 'sanctions-entries', id: entry.id, ...asOfficer(), data: { aliases: 'Mulenga T. Phiri' } as never })
    assert.equal((await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { and: [{ user: { equals: quinn.id } }, { status: { equals: 'open' } }] } })).docs.length, 0, 'the same listed name is still covered by the clearance')
    await payload.update({ collection: 'sanctions-entries', id: entry.id, ...asOfficer(), data: { name: 'Test Phiri Mulenga' } as never })
    assert.equal((await payload.find({ collection: 'screening-hits', overrideAccess: true, where: { and: [{ user: { equals: quinn.id } }, { status: { equals: 'open' } }] } })).docs.length, 1, 'a changed listed name is a new match')
    const srcOnly = await payload.update({ collection: 'sanctions-entries', id: entry.id, ...asOfficer(), data: { listSource: 'Test list ref 004-b' } as never })
    assert.ok(srcOnly)
    assert.ok((await payload.find({ collection: 'compliance-log', overrideAccess: true, where: { and: [{ kind: { equals: 'list-change' } }, { detail: { like: 'source reference only' } }] } })).docs.length >= 1, 'a source-reference change is logged')
  })
  await check('money leaving later is checked again: a request queued before a match, and a cash payout, are refused', async () => {
    const rae = await mkUser('queued-before-hit')
    const ra = await mkAccount(rae.id as number, 908)
    await dep(payload, undefined, { accountId: ra.id, amount: 50_000, method: 'cash', externalReference: `QUEUE-${run}` })
    const w = await createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: ra.id as number, amount: 2_000, reference: `QW-${run}`, data: { owner: rae.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } })
    await decideAs('withdrawal-requests', w.id, ops1, { status: 'approved' })
    await payload.update({ collection: 'users', id: rae.id, overrideAccess: true, data: { name: 'Lungu Test Banda' } as never })
    await payload.create({ collection: 'sanctions-entries', ...asOfficer(), data: { name: 'Banda Lungu', listSource: 'Test list ref 005' } as never })
    const bal = await balance(ra.id as number)
    await denied(decideAs('withdrawal-requests', w.id, ops2, { status: 'paid' }))
    await denied(postWithdrawal(payload, undefined, { accountId: ra.id, amount: 1_000, reference: `QC-${run}`, payout: 'cash' }))
    assert.equal(await balance(ra.id as number), bal)
  })
  await check('three card authorisations just under the threshold raise a structuring flag', async () => {
    const large = riskLimitsTest()
    const sam = await mkUser('card-structurer')
    const sa = await mkAccount(sam.id as number, 909)
    await dep(payload, undefined, { accountId: sa.id, amount: large * 4, method: 'cash', externalReference: `CSTR-${run}` })
    await decisions.setKycLevel(payload, { id: ops1.id, role: 'super-admin' }, { userId: sam.id, level: 'enhanced' })
    const card = await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CRDSTR${run}`, owner: sam.id, account: sa.id, status: 'active', processorRef: `tok_str_${run}`, last4: '3333', expiry: '12/30', dailyLimit: large * 10 } as never })
    for (let i = 1; i <= 3; i++) {
      const r = await authorizeCardPayment(payload, { networkReference: `STR-NET-${run}-${i}`, cardToken: card.processorRef!, amount: large - 100, currency: 'ZMW', merchant: { name: 'Shop', country: 'ZM' }, channel: 'pos', adapter: 'test' })
      assert.equal(r.approved, true, `authorisation ${i}: ${r.code}`)
    }
    assert.equal((await payload.find({ collection: 'risk-flags', overrideAccess: true, where: { and: [{ account: { equals: sa.id } }, { rule: { equals: 'structuring' } }] } })).docs.length, 1)
  })
  await check('the export uses whole Lusaka days and the requested dates in its name', async () => {
    const { exportRange } = await import('../../src/lib/compliance-export')
    const late = exportRange(null, null, new Date('2026-12-12T22:30:00Z'))!
    assert.equal(late.toDay, '2026-12-13', 'at 00:30 in Lusaka the default ends today, Lusaka time')
    const asked = exportRange('2026-12-01', '2026-12-12')!
    assert.equal(`${asked.fromDay}-to-${asked.toDay}`, '2026-12-01-to-2026-12-12')
    assert.equal(asked.start.toISOString(), '2026-11-30T22:00:00.000Z'); assert.equal(asked.end.toISOString(), '2026-12-12T22:00:00.000Z')
    assert.equal(exportRange('2025-01-01', '2026-12-12'), null)
    assert.equal(exportRange('2026-02-31', '2026-03-05'), null, 'an impossible date is refused, not rolled over')
    assert.equal(exportRange('not-a-date', null), null, 'a supplied invalid date is refused, not replaced by the default')
    assert.equal(exportRange(null, '2026-13-01'), null)
    await denied(complianceCsv(payload, asked.start, asked.end, { ...ops1, collection: 'admins' }))
    assert.match(await complianceCsv(payload, new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000), { ...officer, collection: 'admins' }), /compliance-log/)
  })
  await check('the compliance log cannot be written or edited by anyone, and only compliance reads it', async () => {
    const one = (await payload.find({ collection: 'compliance-log', overrideAccess: true, limit: 1 })).docs[0]
    await denied(payload.create({ collection: 'compliance-log', ...asOfficer(), data: { kind: 'kyc-level', detail: 'forged' } as never }))
    await denied(payload.update({ collection: 'compliance-log', id: one.id, ...asOfficer(), data: { detail: 'edited' } as never }))
    await denied(payload.delete({ collection: 'compliance-log', id: one.id, ...asOfficer() }))
    await denied(payload.find({ collection: 'compliance-log', ...asOps1() }))
    await denied(payload.find({ collection: 'sanctions-entries', ...asOps1() }))
    assert.ok((await payload.find({ collection: 'compliance-log', ...asOfficer() })).docs.length > 0)
  })
  await check('the audit export holds the records and neutralises spreadsheet formulas', async () => {
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`)
    assert.equal(csvCell('+1'), `"'+1"`); assert.equal(csvCell('@SUM(A1)'), `"'@SUM(A1)"`); assert.equal(csvCell('plain'), '"plain"')
    const csv = await complianceCsv(payload, new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000))
    assert.match(csv, /compliance-log/); assert.match(csv, /screening-hit/); assert.match(csv, /structuring/)
  })
}

// ---- Branch and teller cash (Phase 8d) ----
{
  const tl = await import('../../src/lib/teller')
  const { postDeposit: dep } = await import('../../src/lib/ledger')
  const recOk = async () => { const rec = await reconcile(payload); assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; ')) }
  const glOf = async (code: string) => (await trialBalance(payload)).rows.find(r => r.code === code)?.balance ?? 0
  const t1 = await mkAdmin('teller', 'drawer-t1'), t2 = await mkAdmin('teller', 'drawer-t2')
  const T1 = { id: t1.id, role: 'teller' }, T2 = { id: t2.id, role: 'teller' }, OPS1 = { id: ops1.id, role: 'operations' }, OPS2 = { id: ops2.id, role: 'operations' }
  const kim = await mkUser('counter-k')
  const ka = await mkAccount(kim.id as number, 911)
  await dep(payload, undefined, { accountId: ka.id, amount: 500_000, method: 'cash', externalReference: `TLR-K-${run}` })
  const drawerOf = async (id: unknown) => payload.findByID({ collection: 'teller-drawers', id: id as number, overrideAccess: true, depth: 0 })
  const threshold = tl.tellerApprovalThreshold()
  let drawer: { id: number | string }

  await check('a teller opens one drawer at a time; other roles cannot open one', async () => {
    drawer = await tl.openDrawer(payload, T1, { branch: 'Lusaka Cairo Road' })
    await denied(tl.openDrawer(payload, T1, { branch: 'Again' }))
    await denied(tl.openDrawer(payload, OPS1, { branch: 'Ops' }))
    assert.equal((await drawerOf(drawer.id)).expectedCash, 0)
  })
  await check('a vault float waits for a second person; the teller cannot approve it; approval moves 1010 to 1011 with the drawer', async () => {
    const vault = await glOf('1010'), drawerGl = await glOf('1011')
    const f = await tl.recordTellerTransaction(payload, T1, { kind: 'float-in', amount: 1_000_000 })
    assert.equal(f.status, 'pending-approval'); assert.equal((await drawerOf(drawer.id)).expectedCash, 0)
    await denied(tl.decideTellerTransaction(payload, T1, { id: f.id, decision: 'approve' }))
    await denied(tl.decideTellerTransaction(payload, { ...T1, role: 'super-admin' }, { id: f.id, decision: 'approve' }))
    await tl.decideTellerTransaction(payload, OPS1, { id: f.id, decision: 'approve' })
    await denied(tl.decideTellerTransaction(payload, OPS2, { id: f.id, decision: 'approve' }))
    assert.equal((await drawerOf(drawer.id)).expectedCash, 1_000_000)
    assert.equal(await glOf('1011'), drawerGl + 1_000_000); assert.equal(await glOf('1010'), vault - 1_000_000)
    await recOk()
  })
  await check('a small counter deposit posts at once against 1011; a large one waits for approval', async () => {
    const bal = await balance(ka.id as number)
    const small = await tl.recordTellerTransaction(payload, T1, { kind: 'cash-deposit', amount: 20_000, accountNumber: ka.accountNumber! })
    assert.equal(small.status, 'posted')
    assert.equal(await balance(ka.id as number), bal + 20_000)
    assert.equal((await drawerOf(drawer.id)).expectedCash, 1_020_000)
    const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: small.ledgerReference! } } })).docs[0]
    const lines = (await payload.find({ collection: 'journal-entries', overrideAccess: true, where: { transaction: { equals: tx.id } } })).docs[0].lines ?? []
    assert.ok(lines.some(l => l.code === '1011' && l.debit === 20_000) && lines.some(l => l.code === '2010' && l.credit === 20_000))
    const big = await tl.recordTellerTransaction(payload, T1, { kind: 'cash-deposit', amount: threshold, accountNumber: ka.accountNumber! })
    assert.equal(big.status, 'pending-approval'); assert.equal(await balance(ka.id as number), bal + 20_000)
    await tl.decideTellerTransaction(payload, OPS1, { id: big.id, decision: 'reject', note: 'Notes failed the counterfeit check' })
    assert.equal(await balance(ka.id as number), bal + 20_000)
    await recOk()
  })
  await check('a counter withdrawal needs an identity check, cash in the drawer and available funds', async () => {
    const bal = await balance(ka.id as number)
    await denied(tl.recordTellerTransaction(payload, T1, { kind: 'cash-withdrawal', amount: 10_000, accountNumber: ka.accountNumber! }))
    const w = await tl.recordTellerTransaction(payload, T1, { kind: 'cash-withdrawal', amount: 10_000, accountNumber: ka.accountNumber!, identityChecked: 'nrc' })
    assert.equal(w.status, 'posted'); assert.equal(await balance(ka.id as number), bal - 10_000)
    assert.equal((await drawerOf(drawer.id)).expectedCash, 1_010_000)
    // More than the drawer holds (after approval, since it is large) is refused and nothing moves.
    const huge = await tl.recordTellerTransaction(payload, T1, { kind: 'cash-withdrawal', amount: 2_000_000, accountNumber: ka.accountNumber!, identityChecked: 'passport' })
    await denied(tl.decideTellerTransaction(payload, OPS1, { id: huge.id, decision: 'approve' }))
    await tl.decideTellerTransaction(payload, OPS1, { id: huge.id, decision: 'reject' })
    assert.equal(await balance(ka.id as number), bal - 10_000)
    await recOk()
  })
  await check('counter withdrawals respect payouts paused and the customer\'s KYC limit', async () => {
    process.env.PAYOUTS_PAUSED = 'true'
    try { await assert.rejects(tl.recordTellerTransaction(payload, T1, { kind: 'cash-withdrawal', amount: 1_000, accountNumber: ka.accountNumber!, identityChecked: 'nrc' }), /paused/) }
    finally { delete process.env.PAYOUTS_PAUSED }
    await decisions.setKycLevel(payload, { id: ops1.id, role: 'super-admin' }, { userId: kim.id, level: 'basic' })
    await denied(tl.recordTellerTransaction(payload, T1, { kind: 'cash-withdrawal', amount: 150_000, accountNumber: ka.accountNumber!, identityChecked: 'nrc' }))
    await decisions.setKycLevel(payload, { id: ops1.id, role: 'super-admin' }, { userId: kim.id, level: 'standard' })
    assert.equal((await drawerOf(drawer.id)).expectedCash, 1_010_000)
  })
  await check('teller drawers and movements cannot be created or changed through the API, and tellers read only their own', async () => {
    await denied(payload.create({ collection: 'teller-drawers', ...as({ ...t1, collection: 'admins' }), data: { reference: `X${run}`, teller: t1.id, branch: 'X', status: 'open', expectedCash: 999 } as never }))
    await denied(payload.update({ collection: 'teller-drawers', id: drawer.id, ...asOps1(), data: { expectedCash: 1 } as never }))
    await denied(payload.create({ collection: 'teller-transactions', ...as({ ...t1, collection: 'admins' }), data: { reference: `Y${run}`, drawer: drawer.id, teller: t1.id, kind: 'float-in', amount: 1, status: 'posted' } as never }))
    assert.equal((await payload.find({ collection: 'teller-drawers', ...as({ ...t2, collection: 'admins' }) })).docs.length, 0)
    assert.equal((await payload.find({ collection: 'teller-drawers', ...as({ ...t1, collection: 'admins' }) })).docs.length, 1)
    await denied(payload.find({ collection: 'teller-drawers', ...as({ ...support, collection: 'admins' }) }))
  })
  await check('closing: refused while a movement waits; the count freezes the drawer; a shortage needs a note; approval empties 1011 into the vault and 1965', async () => {
    const pendingOut = await tl.recordTellerTransaction(payload, T1, { kind: 'float-out', amount: 500_000 })
    await denied(tl.requestDrawerClose(payload, T1, { countedCash: 1_010_000 }))
    await tl.decideTellerTransaction(payload, OPS2, { id: pendingOut.id, decision: 'approve' })
    assert.equal((await drawerOf(drawer.id)).expectedCash, 510_000)
    // More cash back to the vault than the drawer holds is refused at approval, and stays waiting until decided.
    const tooMuch = await tl.recordTellerTransaction(payload, T1, { kind: 'float-out', amount: 600_000 })
    await denied(tl.decideTellerTransaction(payload, OPS1, { id: tooMuch.id, decision: 'approve' }))
    await tl.decideTellerTransaction(payload, OPS1, { id: tooMuch.id, decision: 'reject' })
    // A recount after a rejected count.
    await tl.requestDrawerClose(payload, T1, { countedCash: 400_000 })
    await denied(tl.recordTellerTransaction(payload, T1, { kind: 'cash-deposit', amount: 1_000, accountNumber: ka.accountNumber! }))
    await tl.decideDrawerClose(payload, OPS1, { drawerId: drawer.id, decision: 'reject', note: 'Recount please' })
    assert.equal((await drawerOf(drawer.id)).status, 'open')
    const vault = await glOf('1010'), diff = await glOf('1965'), drawerGl = await glOf('1011')
    await tl.requestDrawerClose(payload, T1, { countedCash: 509_000 })
    await denied(tl.decideDrawerClose(payload, T1, { drawerId: drawer.id, decision: 'approve', note: 'My own drawer looks fine' }))
    await denied(tl.decideDrawerClose(payload, OPS1, { drawerId: drawer.id, decision: 'approve' }))
    await tl.decideDrawerClose(payload, OPS1, { drawerId: drawer.id, decision: 'approve', note: 'K10 short: counted twice, recorded on the shortage log' })
    const closed = await drawerOf(drawer.id)
    assert.equal(closed.status, 'closed'); assert.equal(closed.expectedCash, 0); assert.equal(closed.difference, -1_000)
    assert.equal(await glOf('1011'), drawerGl - 510_000); assert.equal(await glOf('1010'), vault + 509_000); assert.equal(await glOf('1965'), diff + 1_000)
    await recOk()
    await tl.openDrawer(payload, T1, { branch: 'Next shift' })
  })
}

// ---- Staff decisions only through the staff queue (one transaction each) ----
{
  const { createHeldRequest } = await import('../../src/lib/ledger')
  const vic = await mkUser('decision-path')
  const va = await mkAccount(vic.id as number, 921)
  await postDeposit(payload, undefined, { accountId: va.id, amount: 50_000, method: 'cash', externalReference: `DEC-${run}` })
  await check('request statuses cannot be changed through the admin panel or API, by anyone', async () => {
    const w = await createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: va.id as number, amount: 1_000, reference: `DW-${run}`, data: { owner: vic.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } })
    const p = await createHeldRequest(payload, { collection: 'bill-payments', accountId: va.id as number, amount: 1_000, reference: `DB-${run}`, data: { owner: vic.id, category: 'other', biller: 'Test', customerReference: 'R-1' } })
    await denied(payload.update({ collection: 'withdrawal-requests', id: w.id, ...asOps1(), data: { status: 'approved' } as never }))
    await denied(payload.update({ collection: 'bill-payments', id: p.id, ...asOps1(), data: { status: 'approved' } as never }))
    // Even server code with full access must go through the decision functions.
    await denied(payload.update({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true, data: { status: 'paid' } as never }))
    await denied(payload.update({ collection: 'bill-payments', id: p.id, overrideAccess: true, data: { status: 'failed' } as never }))
    assert.equal((await payload.findByID({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true })).status, 'pending')
    await denied(decisions.decideRequest(payload, staffOf(teller), { collection: 'withdrawal-requests', id: w.id, decision: 'approve' }))
    await decisions.decideRequest(payload, staffOf(ops1), { collection: 'withdrawal-requests', id: w.id, decision: 'reject', note: 'Clean-up.' })
    await decisions.decideRequest(payload, staffOf(ops1), { collection: 'bill-payments', id: p.id, decision: 'reject', note: 'Clean-up.' })
  })
  await check('KYC levels and match decisions cannot be changed outside the staff functions; an unrelated edit keeps the current level', async () => {
    await denied(payload.update({ collection: 'users', id: vic.id, overrideAccess: true, data: { kycLevel: 'enhanced' } as never }))
    await decisions.setKycLevel(payload, { id: ops1.id, role: 'super-admin' }, { userId: vic.id, level: 'basic' })
    await payload.update({ collection: 'users', id: vic.id, overrideAccess: true, data: { lowBalanceThreshold: 5_000 } as never })
    assert.equal((await payload.findByID({ collection: 'users', id: vic.id, overrideAccess: true })).kycLevel, 'basic')
    await denied(decisions.setKycLevel(payload, staffOf(ops1), { userId: vic.id, level: 'enhanced' }))
    await denied(decisions.setKycLevel(payload, { id: ops1.id, role: 'super-admin' }, { userId: vic.id, level: 'platinum' }))
    const hit = (await payload.find({ collection: 'screening-hits', overrideAccess: true, limit: 1, where: { status: { equals: 'open' } } })).docs[0]
    if (hit) await denied(payload.update({ collection: 'screening-hits', id: hit.id, overrideAccess: true, data: { status: 'cleared', decisionNote: 'Forged through the API' } as never }))
    await decisions.setKycLevel(payload, { id: ops1.id, role: 'super-admin' }, { userId: vic.id, level: 'standard' })
  })
  await check('a pay decision that fails (payouts paused) changes nothing: status, hold and balance stay as they were', async () => {
    const w = await createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: va.id as number, amount: 1_200, reference: `DP-${run}`, data: { owner: vic.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } })
    await decisions.decideRequest(payload, staffOf(ops1), { collection: 'withdrawal-requests', id: w.id, decision: 'approve' })
    const bal = await balance(va.id as number)
    process.env.PAYOUTS_PAUSED = 'true'
    try { await assert.rejects(decisions.decideRequest(payload, staffOf(ops2), { collection: 'withdrawal-requests', id: w.id, decision: 'pay' }), /paused/) }
    finally { delete process.env.PAYOUTS_PAUSED }
    const doc = await payload.findByID({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true, depth: 0 })
    assert.equal(doc.status, 'approved'); assert.equal(await balance(va.id as number), bal)
    assert.equal((await payload.findByID({ collection: 'holds', id: doc.hold as number, overrideAccess: true })).status, 'active')
    await decisions.decideRequest(payload, staffOf(ops2), { collection: 'withdrawal-requests', id: w.id, decision: 'pay' })
    assert.equal(await balance(va.id as number), bal - 1_200)
  })
}

// ---- Payout monitoring and correction-history limits ----
{
  const { createHeldRequest, postDeposit: dep, reversedSoFar } = await import('../../src/lib/ledger')
  const { sql } = await import('@payloadcms/db-sqlite')
  const raw = (q: unknown) => (payload.db as unknown as { drizzle: { run: (q: unknown) => Promise<unknown> } }).drizzle.run(q)
  const large = riskLimitsTest(), just = large - 100
  const target = await mkUser('monitor-target')
  const ta = await mkAccount(target.id as number, 931)
  await dep(payload, undefined, { accountId: ta.id, amount: 100, method: 'cash', externalReference: `MON-T-${run}` })
  const setup = async (name: string, n: number) => {
    const u = await mkUser(name)
    const acct = await mkAccount(u.id as number, n)
    await dep(payload, undefined, { accountId: acct.id, amount: large * 6, method: 'cash', externalReference: `MON-${name}-${run}` })
    await decisions.setKycLevel(payload, { id: ops1.id, role: 'super-admin' }, { userId: u.id, level: 'enhanced' })
    await payload.create({ collection: 'beneficiaries', overrideAccess: true, data: { owner: u.id, name: 'Target', kind: 'manshya', accountNumber: ta.accountNumber, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() } as never })
    let k = 0
    const send = () => postTransfer(payload, { fromAccountNumber: acct.accountNumber!, toAccountNumber: ta.accountNumber!, amount: just, narrative: 'm', idempotencyKey: `MON-${name}-${run}-${++k}`.padEnd(36, '0').slice(0, 36).replace(/[^0-9a-f-]/gi, 'a'), ownerId: u.id as number })
    const flags = async () => (await payload.find({ collection: 'risk-flags', overrideAccess: true, where: { and: [{ account: { equals: acct.id } }, { rule: { equals: 'structuring' } }] } })).docs.length
    return { u, acct, send, flags }
  }
  await check('payout monitoring: a request reserved today is flagged once (at request), not again when paid', async () => {
    const { u, acct, send, flags } = await setup('mon-same-day', 932)
    await send(); await send()
    const w = await createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: acct.id as number, amount: just, reference: `MONW1-${run}`, data: { owner: u.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } })
    assert.equal(await flags(), 1)
    await decisions.decideRequest(payload, staffOf(ops1), { collection: 'withdrawal-requests', id: w.id, decision: 'approve' })
    await decisions.decideRequest(payload, staffOf(ops2), { collection: 'withdrawal-requests', id: w.id, decision: 'pay' })
    assert.equal(await flags(), 1, 'paying it does not flag it a second time')
  })
  await check('payout monitoring: a request reserved on an earlier day is monitored when it is paid', async () => {
    const { u, acct, send, flags } = await setup('mon-earlier-day', 933)
    const w = await createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: acct.id as number, amount: just, reference: `MONW2-${run}`, data: { owner: u.id, payoutMethod: 'bank-account', payoutDetails: 'Test 000111' } })
    const doc = await payload.findByID({ collection: 'withdrawal-requests', id: w.id, overrideAccess: true, depth: 0 })
    await raw(sql`UPDATE holds SET created_at = ${new Date(Date.now() - 86_400_000 * 1.5).toISOString()} WHERE id = ${doc.hold as number}`)
    await send(); await send()
    assert.equal(await flags(), 0)
    await decisions.decideRequest(payload, staffOf(ops1), { collection: 'withdrawal-requests', id: w.id, decision: 'approve' })
    await decisions.decideRequest(payload, staffOf(ops2), { collection: 'withdrawal-requests', id: w.id, decision: 'pay' })
    assert.equal(await flags(), 1)
  })
  await check('payout monitoring: a payout with no reservation (cash) is monitored', async () => {
    const { acct, send, flags } = await setup('mon-no-hold', 934)
    await send(); await send()
    await postWithdrawal(payload, undefined, { accountId: acct.id, amount: just, reference: `MONC-${run}`, payout: 'cash' })
    assert.equal(await flags(), 1)
  })
  await check('correction chains are capped in depth when posted, and every accepted chain can be read', async () => {
    const u = await mkUser('deep-chain'), acct = await mkAccount(u.id as number, 935)
    await dep(payload, undefined, { accountId: acct.id, amount: 10_000, method: 'cash', externalReference: `DEEP-${run}` })
    const payout = await postWithdrawal(payload, undefined, { accountId: acct.id, amount: 1_000, reference: `DEEPW-${run}`, payout: 'bank-account' })
    let parent = payout.reference, direction: 'credit' | 'debit' = 'credit', accepted = 0, refused = false
    for (let i = 0; i < 12; i++) {
      try {
        const c = await postAdjustment(payload, undefined, { accountId: acct.id, kind: 'reversal', direction, amount: 100, reason: `Layer ${i}`, relatedReference: parent })
        parent = c.reference; direction = direction === 'credit' ? 'debit' : 'credit'; accepted++
      } catch (e) { assert.match(String((e as Error).message), /too many layers/); refused = true; break }
    }
    assert.ok(refused, 'a correction beyond the cap is refused'); assert.ok(accepted >= 6 && accepted <= 9, `accepted ${accepted} layers`)
    const so = await reversedSoFar(payload, undefined, payout.reference)
    assert.ok(so && so.reversed <= 1_000, 'the accepted chain is read in full')
  })
  await check('a correction history longer than 500 rows is read in full', async () => {
    const u = await mkUser('long-history'), acct = await mkAccount(u.id as number, 936)
    await dep(payload, undefined, { accountId: acct.id, amount: 10_000, method: 'cash', externalReference: `LONG-${run}` })
    const payout = await postWithdrawal(payload, undefined, { accountId: acct.id, amount: 1_000, reference: `LONGW-${run}`, payout: 'bank-account' })
    // Throwaway database: 501 one-ngwee correction rows are written directly (no balance change) to test the reader.
    for (let i = 0; i < 501; i++) {
      await raw(sql`INSERT INTO transactions (reference, account_id, owner_id, type, direction, amount, balance_after, narrative, group_id, status, related_reference, updated_at, created_at) VALUES (${`LONGC-${run}-${i}`}, ${acct.id}, ${u.id}, 'reversal', 'credit', 1, 0, 'test row', ${`g-${run}-${i}`}, 'posted', ${payout.reference}, ${new Date().toISOString()}, ${new Date().toISOString()})`)
    }
    const so = await reversedSoFar(payload, undefined, payout.reference)
    assert.equal(so?.reversed, 501); assert.equal(so?.remaining, 499)
  })
}

// ---- Review follow-ups: same-direction links, clock order, per-user limits ----
{
  const { postDeposit: dep } = await import('../../src/lib/ledger')
  const gw = await import('../../src/lib/payment-gateway')
  const { rateLimitSubject } = await import('../../src/lib/rate-limit')
  const { sql } = await import('@payloadcms/db-sqlite')
  const raw = (q: unknown) => (payload.db as unknown as { drizzle: { run: (q: unknown) => Promise<unknown> } }).drizzle.run(q)
  await check('a further debit quoting a payout is not a correction of it: reversing that debit is held only to its own amount', async () => {
    const u = await mkUser('same-direction'), acct = await mkAccount(u.id as number, 941)
    await dep(payload, undefined, { accountId: acct.id, amount: 10_000, method: 'cash', externalReference: `SAME-${run}` })
    const payout = await postWithdrawal(payload, undefined, { accountId: acct.id, amount: 100, reference: `SAMEW-${run}`, payout: 'bank-account' })
    const debit = await postAdjustment(payload, undefined, { accountId: acct.id, kind: 'adjustment', direction: 'debit', amount: 200, reason: 'Charge linked to the payout', relatedReference: payout.reference })
    const bal = await balance(acct.id as number)
    await postAdjustment(payload, undefined, { accountId: acct.id, kind: 'reversal', direction: 'credit', amount: 200, reason: 'Charge reversed', relatedReference: debit.reference })
    assert.equal(await balance(acct.id as number), bal + 200)
  })
  await check('reconciliation follows ledger order, not clock order: a correction timestamped after its return still counts', async () => {
    const u = await mkUser('clock-skew'), acct = await mkAccount(u.id as number, 942)
    await dep(payload, undefined, { accountId: acct.id, amount: 10_000, method: 'cash', externalReference: `SKEW-${run}` })
    const w = await payload.create({ collection: 'withdrawal-requests', overrideAccess: true, data: { reference: `SKEWW-${run}`, account: acct.id, owner: u.id, amount: 1_000, payoutMethod: 'bank-account', payoutDetails: 'Test 000111222', status: 'pending' } as never })
    await decideAs('withdrawal-requests', w.id, ops1, { status: 'approved' }); await decideAs('withdrawal-requests', w.id, ops2, { status: 'paid' })
    const corr = await postAdjustment(payload, undefined, { accountId: acct.id, kind: 'reversal', direction: 'credit', amount: 300, reason: 'Partial correction', relatedReference: `WDR-${w.reference}` })
    await gw.receivePayoutResult(payload, { rail: 'eft', providerReference: `SKEW-PRV-${run}`, payoutReference: w.reference!, result: 'returned', adapter: 'test' })
    // The correction's clock time is moved after the return (a clock that stepped back, or skew between instances).
    await raw(sql`UPDATE transactions SET created_at = ${new Date(Date.now() + 3_600_000).toISOString()} WHERE id = ${corr.id}`)
    const reports = await gw.gatewayReport(payload, new Date(Date.now() - 86_400_000))
    for (const r of reports) for (const c of r.checks) assert.ok(c.ok, `${r.rail}: ${c.name} (${c.detail})`)
  })
  await check('the staff action limit is per account, whatever address the requests come from', async () => {
    const subject = `admin:probe-${run}`
    for (let i = 0; i < 60; i++) rateLimitSubject(subject, 'test-action')
    assert.throws(() => rateLimitSubject(subject, 'test-action'), /Too many requests/)
    rateLimitSubject(`admin:other-${run}`, 'test-action')
  })
}

// ---- Staff money workflows: one ledger transaction each, no other path ----
{
  const smd = await mkUser('smd1'), smdAcc = await mkAccount(smd.id as number, 951)
  const other = await mkUser('smd2')
  const tellerS = staffOf(teller), ops1S = staffOf(ops1), ops2S = staffOf(ops2), supportS = staffOf(support)
  await check('staff money records cannot be created or changed outside the staff workflows, even by server code', async () => {
    await denied(payload.create({ collection: 'deposits', overrideAccess: true, data: { account: smdAcc.id, amountKwacha: 50, method: 'cash', externalReference: `SMD-RAW-${run}` } as never }))
    await denied(payload.create({ collection: 'deposits', ...as({ ...teller, collection: 'admins' }), data: { account: smdAcc.id, amountKwacha: 50, method: 'cash', externalReference: `SMD-RAW2-${run}` } as never }))
    await denied(payload.create({ collection: 'adjustments', overrideAccess: true, data: { account: smdAcc.id, kind: 'refund', direction: 'credit', amountKwacha: 50, reason: 'Raw' } as never }))
    await denied(payload.create({ collection: 'adjustments', ...asOps1(), data: { account: smdAcc.id, kind: 'refund', direction: 'credit', amountKwacha: 50, reason: 'Raw' } as never }))
    assert.equal(await balance(smdAcc.id as number), 0)
    const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `SMDL-${run}`, owner: smd.id, account: smdAcc.id, amount: 10_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
    await denied(payload.update({ collection: 'loan-applications', id: l.id, overrideAccess: true, data: { status: 'approved', staffNote: 'raw' } as never }))
    await denied(payload.update({ collection: 'loan-applications', id: l.id, ...asOps1(), data: { status: 'approved', staffNote: 'raw' } as never }))
    await denied(payload.update({ collection: 'loan-applications', id: l.id, overrideAccess: true, data: { outstanding: 0 } as never }))
    const code = await payload.create({ collection: 'cash-out-codes', overrideAccess: true, depth: 0, data: { reference: `SMDC-${run}`, account: smdAcc.id, owner: smd.id, amount: 1_000, codeHash: hashCashCode(payload, `SMDC-${run}`, '12345678'), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), status: 'ready' } as never })
    await denied(payload.update({ collection: 'cash-out-codes', id: code.id, overrideAccess: true, data: { status: 'collected' } as never }))
    await denied(payload.update({ collection: 'cash-out-codes', id: code.id, overrideAccess: true, data: { status: 'cancelled' } as never }))
    await denied(payload.create({ collection: 'cash-out-codes', overrideAccess: true, data: { reference: `SMDX-${run}`, account: smdAcc.id, owner: smd.id, amount: 1_000, codeHash: 'x', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), status: 'collected' } as never }))
    assert.equal((await payload.findByID({ collection: 'cash-out-codes', id: code.id, overrideAccess: true })).status, 'ready')
  })
  await check('a deposit credits once with its record, in one transaction; only tellers and operations record one', async () => {
    const ref = `SMD-DEP-${run}`
    await denied(money.recordDeposit(payload, supportS, { accountId: smdAcc.id, amountKwacha: 25, method: 'bank-transfer', externalReference: ref }))
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 0, method: 'bank-transfer', externalReference: ref }))
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 25, method: 'barter', externalReference: ref }))
    const dep = await money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 25, method: 'bank-transfer', externalReference: ref })
    assert.ok(dep.transaction, 'the deposit record carries its posting')
    assert.equal(await balance(smdAcc.id as number), 2_500)
    await denied(money.recordDeposit(payload, staffOf(ops1), { accountId: smdAcc.id, amountKwacha: 25, method: 'bank-transfer', externalReference: ref }))
    assert.equal(await balance(smdAcc.id as number), 2_500)
    assert.equal((await payload.count({ collection: 'deposits', overrideAccess: true, where: { externalReference: { equals: ref } } })).totalDocs, 1)
  })
  await check('a deposit whose record fails after its credit posted rolls the credit back; the retry credits once', async () => {
    const ref = `SMD-ROLL-${run}`
    const { sql } = await import('@payloadcms/db-sqlite')
    const db = (payload.db as unknown as { drizzle: { run: (q: unknown) => Promise<unknown> } }).drizzle
    // A deposit row with this reference but no posting: the duplicate check (on postings) passes and the credit posts,
    // then the deposit record cannot be saved (the reference is unique), after the posting.
    await db.run(sql`INSERT INTO deposits (account_id, amount_kwacha, method, external_reference) VALUES (${smdAcc.id}, 1, 'cheque', ${ref})`)
    const before = await balance(smdAcc.id as number)
    const journals = (await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs
    await assert.rejects(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 40, method: 'cheque', externalReference: ref }))
    assert.equal(await balance(smdAcc.id as number), before, 'the credit must roll back with the record')
    assert.equal((await payload.count({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: `DEP-${ref}` } } })).totalDocs, 0)
    assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs, journals)
    await db.run(sql`DELETE FROM deposits WHERE external_reference = ${ref} AND transaction_id IS NULL`)
    await money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 40, method: 'cheque', externalReference: ref })
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 40, method: 'cheque', externalReference: ref }))
    assert.equal(await balance(smdAcc.id as number), before + 4_000)
    assert.equal((await payload.count({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: `DEP-${ref}` } } })).totalDocs, 1)
  })
  await check('an overlong reference or an impossible receipt date is refused; a cash receipt credits once', async () => {
    const cashRef = `SMD-CASH-${run}`
    const beforeCash = await balance(smdAcc.id as number)
    await money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cash', externalReference: cashRef })
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cash', externalReference: cashRef }))
    assert.equal(await balance(smdAcc.id as number), beforeCash + 500)
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cheque', externalReference: `SMD-FEB-${run}`, receivedAt: '2026-02-30' }))
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cheque', externalReference: `SMD-ISO-${run}`, receivedAt: '2026-12-01T10:00:00Z' }))
    // Just after midnight in Lusaka (22:30 UTC the day before), today's Lusaka date is accepted and tomorrow's is not.
    assert.equal(money.receiptDate('2026-12-12', new Date('2026-12-11T22:30:00Z')).slice(0, 10), '2026-12-12')
    assert.throws(() => money.receiptDate('2026-12-13', new Date('2026-12-11T22:30:00Z')))
    assert.equal(money.receiptDate('2026-02-28').slice(0, 10), '2026-02-28')
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cheque', externalReference: `SMD-${'x'.repeat(1001)}` }))
    // The longest receipt reference (1,000) can still be corrected: its posting reference is quoted whole.
    const longest = `SMD-MAX-${run}-`.padEnd(1000, 'z')
    await money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 2, method: 'cheque', externalReference: longest })
    const beforeRev = await balance(smdAcc.id as number)
    const rev = await money.createAdjustment(payload, ops1S, { accountId: smdAcc.id, kind: 'reversal', direction: 'debit', amountKwacha: 2, reason: 'Entered in error', relatedReference: `DEP-${longest}` })
    await money.decideAdjustment(payload, ops2S, { id: rev.id, decision: 'approve' })
    assert.equal(await balance(smdAcc.id as number), beforeRev - 200)
    // A short or long (but bounded) provider reference is taken exactly as given.
    // Two characters, unused on this database (so a rerun on the same database never reuses a committed one).
    let short = ''
    for (let i = 0; i < 50 && !short; i++) {
      const c = Math.random().toString(36).slice(2, 4).toUpperCase()
      if (c.length === 2 && !(await payload.count({ collection: 'transactions', overrideAccess: true, where: { reference: { equals: `DEP-${c}` } } })).totalDocs) short = c
    }
    assert.equal(short.length, 2, 'no unused two-character reference found')
    await money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 1, method: 'cheque', externalReference: short })
    await money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 1, method: 'mobile-money', externalReference: `SMD-LONG-${run}-${'y'.repeat(120)}` })
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cheque', externalReference: `SMD-FUT-${run}`, receivedAt: new Date(Date.now() + 86_400_000).toISOString() }))
    await denied(money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cheque', externalReference: `SMD-BAD-${run}`, receivedAt: 'not a date' }))
    const dated = await money.recordDeposit(payload, tellerS, { accountId: smdAcc.id, amountKwacha: 5, method: 'cheque', externalReference: `SMD-DATE-${run}`, receivedAt: '2026-12-01' })
    assert.equal(String(dated.receivedAt).slice(0, 10), '2026-12-01', 'the receipt date is kept on the record')
  })
  await check('a cash code is cancelled only by its owner or operations, and a cancelled code never pays', async () => {
    const mk = (r: string) => payload.create({ collection: 'cash-out-codes', overrideAccess: true, depth: 0, data: { reference: r, account: smdAcc.id, owner: smd.id, amount: 500, codeHash: hashCashCode(payload, r, '87654321'), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), status: 'ready' } as never })
    const c1 = await mk(`SMDK-${run}`)
    await denied(money.cancelCashCode(payload, { id: c1.id, ownerId: other.id }))
    await denied(money.cancelCashCode(payload, { id: c1.id, staff: tellerS }))
    await denied(money.collectCashCode(payload, { id: c1.id, code: '87654321', staff: tellerS }))
    await denied(money.collectCashCode(payload, { id: c1.id, code: '00000000', staff: ops1S }))
    await money.cancelCashCode(payload, { id: c1.id, ownerId: smd.id })
    const before = await balance(smdAcc.id as number)
    await denied(money.collectCashCode(payload, { id: c1.id, code: '87654321', staff: ops1S }))
    assert.equal(await balance(smdAcc.id as number), before)
    const c2 = await mk(`SMDJ-${run}`)
    await money.collectCashCode(payload, { id: c2.id, code: '87654321', staff: ops1S })
    assert.equal(await balance(smdAcc.id as number), before - 500)
    await denied(money.collectCashCode(payload, { id: c2.id, code: '87654321', staff: ops2S }))
    await denied(money.cancelCashCode(payload, { id: c2.id, staff: ops2S }))
    assert.equal(await balance(smdAcc.id as number), before - 500)
  })
  await check('a credit adjustment posts with its record; an approved debit posts the recorded amount once', async () => {
    const before = await balance(smdAcc.id as number)
    const credit = await money.createAdjustment(payload, ops1S, { accountId: smdAcc.id, kind: 'refund', amountKwacha: 3, reason: 'Fee refunded' })
    assert.equal(credit.status, 'posted'); assert.ok(credit.transaction)
    assert.equal(await balance(smdAcc.id as number), before + 300)
    const debit = await money.createAdjustment(payload, ops1S, { accountId: smdAcc.id, kind: 'fee', amountKwacha: 2, reason: 'Card fee' })
    assert.equal(debit.status, 'pending-approval'); assert.equal(await balance(smdAcc.id as number), before + 300)
    await denied(money.decideAdjustment(payload, ops2S, { id: debit.id, decision: 'reject' })) // no reason
    // Two approvals racing: exactly one posts.
    const raced = await Promise.allSettled([money.decideAdjustment(payload, ops2S, { id: debit.id, decision: 'approve' }), money.decideAdjustment(payload, ops2S, { id: debit.id, decision: 'approve' })])
    assert.equal(raced.filter(r => r.status === 'fulfilled').length, 1)
    assert.equal(await balance(smdAcc.id as number), before + 100)
    await denied(money.createAdjustment(payload, ops1S, { accountId: smdAcc.id, kind: 'reversal', direction: 'debit', amountKwacha: 1, reason: 'No reference' }))
    await denied(money.createAdjustment(payload, ops1S, { accountId: smdAcc.id, kind: 'adjustment', amountKwacha: 1, reason: 'No direction' }))
    // A long reference is refused whole, never shortened onto a different posting.
    await denied(money.createAdjustment(payload, ops1S, { accountId: smdAcc.id, kind: 'reversal', direction: 'credit', amountKwacha: 1, reason: 'Long ref', relatedReference: `DEP-${'x'.repeat(1097)}` }))
  })
  await check('loan payout and its loan record commit together; a failed payout leaves the loan approved and the balance alone', async () => {
    const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `SMDP-${run}`, owner: smd.id, account: smdAcc.id, amount: 5_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000 } as never })
    await money.decideLoan(payload, ops1S, { id: l.id, decision: 'review' })
    await denied(money.decideLoan(payload, supportS, { id: l.id, decision: 'approve', note: 'x' }))
    await money.decideLoan(payload, ops1S, { id: l.id, decision: 'approve', note: 'Approved' })
    // Freeze the account: the payout is refused inside the transaction, and nothing about the loan changes.
    const openStatus = (await payload.findByID({ collection: 'accounts', id: smdAcc.id, overrideAccess: true, depth: 0 })).status
    await payload.update({ collection: 'accounts', id: smdAcc.id, overrideAccess: true, data: { status: 'frozen' } as never })
    const before = await balance(smdAcc.id as number)
    await assert.rejects(money.decideLoan(payload, ops2S, { id: l.id, decision: 'disburse', interestRatePct: 12, agreementSigned: true }))
    const still = await payload.findByID({ collection: 'loan-applications', id: l.id, overrideAccess: true, depth: 0 })
    assert.equal(still.status, 'approved'); assert.ok(!still.disbursementTransaction); assert.ok(!still.agreementSigned, 'a refused payout must not save its terms')
    assert.equal(await balance(smdAcc.id as number), before)
    await payload.update({ collection: 'accounts', id: smdAcc.id, overrideAccess: true, data: { status: openStatus } as never })
    const done = await money.decideLoan(payload, ops2S, { id: l.id, decision: 'disburse', interestRatePct: 12, agreementSigned: true })
    assert.equal(done.status, 'disbursed'); assert.equal(await balance(smdAcc.id as number), before + 5_000)
    await denied(money.decideLoan(payload, ops2S, { id: l.id, decision: 'disburse', interestRatePct: 12, agreementSigned: true }))
    assert.equal(await balance(smdAcc.id as number), before + 5_000)
    const rec = await reconcile(payload)
    assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
  })
  await check('a tiny interest rate never books less than the amount lent; a "not yet" agreement blocks the payout', async () => {
    const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `SMDT-${run}`, owner: smd.id, account: smdAcc.id, amount: 60_000, termMonths: 6, purpose: 'business', employment: 'Shop', monthlyIncome: 500_000, agreementSigned: true } as never })
    await money.decideLoan(payload, ops1S, { id: l.id, decision: 'approve', note: 'Approved' })
    await denied(money.decideLoan(payload, ops2S, { id: l.id, decision: 'disburse', interestRatePct: 12, agreementSigned: false }))
    const done = await money.decideLoan(payload, ops2S, { id: l.id, decision: 'disburse', interestRatePct: 1.6e-13, agreementSigned: true })
    assert.ok((done.totalRepayable ?? 0) >= 60_000, `booked ${done.totalRepayable} for 60,000 lent`)
  })
  await check('a payout booked with the earlier instalment formula completes on retry with its booked terms, credited once', async () => {
    // K129,654 over 3 months at 1%: the earlier formula gives 4,329,006 a month, the current one 4,329,005.
    const principal = 12_965_400, n = 3, r = 1 / 100 / 12, earlier = Math.ceil((principal * r) / (1 - (1 + r) ** -n))
    assert.notEqual(earlier, Math.ceil((principal * r) / -Math.expm1(-n * Math.log1p(r))), 'the two formulas must differ for this case')
    const l = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `SMDE-${run}`, owner: smd.id, account: smdAcc.id, amount: principal, termMonths: n, purpose: 'business', employment: 'Shop', monthlyIncome: 50_000_000 } as never })
    await money.decideLoan(payload, ops1S, { id: l.id, decision: 'approve', note: 'Approved' })
    // The payout committed under the earlier formula, but the loan was never saved as disbursed.
    await postLoanDisbursement(payload, undefined, { accountId: smdAcc.id, amount: principal, loanReference: `SMDE-${run}`, totalRepayable: earlier * n })
    const before = await balance(smdAcc.id as number)
    const done = await money.decideLoan(payload, ops2S, { id: l.id, decision: 'disburse', interestRatePct: 1, agreementSigned: true })
    assert.equal(done.status, 'disbursed'); assert.equal(done.totalRepayable, earlier * n); assert.equal(done.monthlyInstalment, earlier)
    assert.equal(await balance(smdAcc.id as number), before, 'completing an existing payout must not credit again')
    const rec = await reconcile(payload)
    assert.ok(rec.ok, rec.checks.filter(c => !c.ok).map(c => `${c.name}: expected ${c.expected}, got ${c.actual}`).join('; '))
  })
}

// ---- Cash Send, App PIN, beneficiaries and bank selection ----
{
  const { availableBalance } = await import('../../src/lib/ledger')
  const { hashPin, checkPin } = await import('../../src/lib/pin-hash')
  const { verifyAppPin, MAX_APP_PIN_FAILS } = await import('../../src/lib/app-pin')
  const { transferTarget, savedBeneficiary, payoutInstruction } = await import('../../src/lib/beneficiaries')
  const { checkBankDetails, banksIn } = await import('../../src/lib/banks')
  const { randomUUID } = await import('node:crypto')
  const sender = await mkUser('cashsend1'), other = await mkUser('cashsend2'), otherUser = other
  const sAcc = await mkAccount(sender.id as number, 961), oAcc = await mkAccount(other.id as number, 962)
  await money.recordDeposit(payload, staffOf(teller), { accountId: sAcc.id, amountKwacha: 1000, method: 'cheque', externalReference: `CS-FUND-${run}` })
  const send = (amount: number, pin = '4826', requestKey = randomUUID()) => money.createCashSend(payload, { ownerId: sender.id as number, accountId: sAcc.id as number, amount, pin, requestKey })
  const codeDoc = async (reference: string) => (await payload.find({ collection: 'cash-out-codes', overrideAccess: true, showHiddenFields: true, depth: 0, limit: 1, where: { reference: { equals: reference } } } as never)).docs[0] as unknown as { id: number; status: string; pinHash: string; codeHash: string; hold: number; pinFails: number }
  const opsS = staffOf(ops1)

  await check('Cash Send reserves the amount at once with a 10-digit code; PIN and code are stored only as hashes; a repeat reserves nothing more', async () => {
    const key = randomUUID()
    const r = await send(20_000, '4826', key)
    assert.ok(!r.repeated && /^\d{10}$/.test(r.code ?? ''), 'a 10-digit code is returned once')
    assert.equal(await balance(sAcc.id as number), 100_000, 'the balance is unchanged until collected')
    assert.equal(await availableBalance(payload, undefined, sAcc.id), 80_000, 'the available balance drops at once')
    const d = await codeDoc(r.reference)
    assert.match(d.pinHash, /^[0-9a-f]{32}:[0-9a-f]{64}$/, 'the PIN is a salted scrypt hash'); assert.ok(checkPin('4826', d.pinHash)); assert.notEqual(d.codeHash, r.code)
    const hold = await payload.findByID({ collection: 'holds', id: d.hold, overrideAccess: true, depth: 0 })
    assert.equal(hold.source, 'cash-send'); assert.equal(hold.amount, 20_000); assert.equal(hold.status, 'active')
    const again = await send(20_000, '4826', key)
    assert.ok(again.repeated && again.code === null && again.reference === r.reference)
    assert.equal(await availableBalance(payload, undefined, sAcc.id), 80_000, 'a repeated request reserves nothing more')
    await money.cancelCashCode(payload, { id: d.id, ownerId: sender.id as number })
    assert.equal(await availableBalance(payload, undefined, sAcc.id), 100_000, 'cancelling releases the reservation')
  })
  await check('Cash Send refuses weak PINs, amounts outside the limits and more money than is available', async () => {
    for (const pin of ['1234', '0000', '4321', '1212', '12345', 'abcd']) await denied(send(5_000, pin))
    await denied(send(500)) // under K10
    await denied(send(10_000_000)) // over the per-code limit
    await denied(send(150_000)) // more than available
    assert.equal(await availableBalance(payload, undefined, sAcc.id), 100_000)
  })
  await check('the right code and PIN pay out once and spend the reservation; a second collection is refused', async () => {
    const r = await send(15_000)
    const d = await codeDoc(r.reference)
    await money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '4826', staff: opsS })
    assert.equal(await balance(sAcc.id as number), 85_000, 'debited once')
    assert.equal(await availableBalance(payload, undefined, sAcc.id), 85_000, 'no reservation left behind')
    assert.equal((await codeDoc(r.reference)).status, 'collected')
    await denied(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '4826', staff: opsS }))
    assert.equal(await balance(sAcc.id as number), 85_000)
    assert.ok((await payload.count({ collection: 'notifications', overrideAccess: true, where: { and: [{ owner: { equals: sender.id } }, { title: { equals: 'Cash Send collected' } }] } })).totalDocs >= 1)
  })
  await check('three wrong withdrawal PINs block the code and return the money; a wrong code never pays', async () => {
    const r = await send(10_000)
    const d = await codeDoc(r.reference)
    await denied(money.collectCashCode(payload, { id: d.id, code: '0000000000', pin: '4826', staff: opsS }))
    assert.equal((await codeDoc(r.reference)).pinFails, 0, 'a wrong code is not counted against the PIN')
    await assert.rejects(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '1111', staff: opsS }), /2 attempts left/)
    await assert.rejects(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '2222', staff: opsS }), /1 attempt left/)
    await assert.rejects(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '3333', staff: opsS }), /blocked/)
    assert.equal((await codeDoc(r.reference)).status, 'blocked')
    assert.equal(await availableBalance(payload, undefined, sAcc.id), 85_000, 'the reservation is released')
    await denied(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '4826', staff: opsS }))
    assert.equal(await balance(sAcc.id as number), 85_000, 'a blocked code never pays, even with the right PIN')
  })
  await check('an expired Cash Send is refused and only its owner or operations can cancel one', async () => {
    const r = await send(5_000)
    const d = await codeDoc(r.reference)
    await denied(money.cancelCashCode(payload, { id: d.id, ownerId: other.id as number }))
    await denied(money.cancelCashCode(payload, { id: d.id, staff: staffOf(teller) }))
    await payload.update({ collection: 'cash-out-codes', id: d.id, overrideAccess: true, depth: 0, data: { expiresAt: new Date(Date.now() - 60_000).toISOString() } as never })
    await denied(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '4826', staff: opsS }))
    assert.equal(await balance(sAcc.id as number), 85_000)
    await money.cancelCashCode(payload, { id: d.id, staff: opsS })
    assert.equal(await availableBalance(payload, undefined, sAcc.id), 85_000)
  })
  await check('Cash Send codes cannot be created or redeemed outside the workflow', async () => {
    await denied(payload.create({ collection: 'cash-out-codes', overrideAccess: true, data: { reference: `CS-RAW-${run}`, account: sAcc.id, owner: sender.id, amount: 1_000, codeHash: 'x', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), status: 'collected' } as never }))
    const r = await send(2_000)
    const d = await codeDoc(r.reference)
    await denied(payload.update({ collection: 'cash-out-codes', id: d.id, overrideAccess: true, data: { status: 'collected' } as never }))
    const fetched = await payload.findByID({ collection: 'cash-out-codes', id: d.id, overrideAccess: false, user: { ...sender, collection: 'users' } as never, depth: 0 }) as unknown as Record<string, unknown>
    assert.equal(fetched.pinHash, undefined, 'the PIN hash is never readable through the API'); assert.equal(fetched.codeHash, undefined)
    await money.cancelCashCode(payload, { id: d.id, ownerId: sender.id as number })
  })
  await check('the App PIN authorises a transaction; wrong PINs count to the limit and then remove the PIN', async () => {
    await denied(verifyAppPin(payload, sender.id as number, '482913')) // no App PIN set yet
    await payload.update({ collection: 'users', id: sender.id, overrideAccess: true, depth: 0, data: { appPinHash: hashPin('482913'), appPinFails: 0 } as never })
    assert.equal(await verifyAppPin(payload, sender.id as number, '482913'), 'ok')
    for (let i = 1; i < MAX_APP_PIN_FAILS; i++) await assert.rejects(verifyAppPin(payload, sender.id as number, '000001'), /not correct/)
    await payload.update({ collection: 'users', id: sender.id, overrideAccess: true, depth: 0, data: { sessions: [{ id: `s-${run}`, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString() }] } as never })
    assert.equal(await verifyAppPin(payload, sender.id as number, '000001'), 'locked')
    const u = await payload.findByID({ collection: 'users', id: sender.id, overrideAccess: true, showHiddenFields: true, depth: 0 } as never) as unknown as { appPinHash: string | null; sessions?: unknown[] | null }
    assert.equal(u.appPinHash, null, 'the PIN is removed at the limit')
    assert.equal((u.sessions ?? []).length, 0, 'every signed-in session ends in the same transaction')
    await denied(verifyAppPin(payload, sender.id as number, '482913'))
  })
  await check('banks are offered only in their own country and each bank\'s account-number format is checked', async () => {
    assert.ok(banksIn('ZM').every(b => b.country === 'ZM') && banksIn('ZA').every(b => b.country === 'ZA'))
    assert.ok(banksIn('ZM').some(b => b.name === 'Zanaco') && banksIn('ZA').some(b => b.name === 'Capitec'))
    assert.equal(checkBankDetails({ country: 'ZM', bankCode: 'za-capitec', accountNumber: '1234567890' }).ok, false, 'a South African bank cannot be chosen for Zambia')
    assert.equal(checkBankDetails({ country: 'ZA', bankCode: 'za-capitec', accountNumber: '123456789' }).ok, false, 'Capitec account numbers have 10 digits')
    assert.equal(checkBankDetails({ country: 'ZA', bankCode: 'za-capitec', accountNumber: '12345678AB' }).ok, false)
    assert.equal(checkBankDetails({ country: 'NG', bankCode: 'zm-zanaco', accountNumber: '1234567890' }).ok, false)
    const ok = checkBankDetails({ country: 'ZA', bankCode: 'za-capitec', accountNumber: '1234 567 890' })
    assert.ok(ok.ok && ok.accountNumber === '1234567890')
    assert.match(payoutInstruction({ kind: 'bank-account', name: 'Jane Banda', bankName: 'Capitec', country: 'ZA', bankCode: 'za-capitec', bankAccountNumber: '1234567890' }), /branch code 470010/)
  })
  await check('concurrent wrong withdrawal PINs each count once: three at once block the code and return the money', async () => {
    const r = await send(3_000)
    const d = await codeDoc(r.reference)
    const before = await availableBalance(payload, undefined, sAcc.id)
    const tries = await Promise.allSettled(['1111', '2222', '3333'].map(pin => money.collectCashCode(payload, { id: d.id, code: r.code!, pin, staff: opsS })))
    assert.ok(tries.every(t => t.status === 'rejected'))
    const after = await codeDoc(r.reference)
    assert.equal(after.status, 'blocked', 'three concurrent wrong PINs must block the code'); assert.equal(after.pinFails, 3)
    assert.equal(await availableBalance(payload, undefined, sAcc.id), before + 3_000)
  })
  await check('concurrent wrong App PINs each count once and remove the PIN at the limit', async () => {
    await payload.update({ collection: 'users', id: other.id, overrideAccess: true, depth: 0, data: { appPinHash: hashPin('573920'), appPinFails: 0 } as never })
    const tries = await Promise.allSettled(Array.from({ length: MAX_APP_PIN_FAILS }, () => verifyAppPin(payload, other.id as number, '000002')))
    assert.equal(tries.filter(t => t.status === 'fulfilled' && t.value === 'locked').length, 1, 'exactly one attempt reaches the limit')
    const u = await payload.findByID({ collection: 'users', id: other.id, overrideAccess: true, showHiddenFields: true, depth: 0 } as never) as unknown as { appPinHash: string | null }
    assert.equal(u.appPinHash, null)
    await denied(verifyAppPin(payload, other.id as number, '573920')) // the right PIN no longer works once removed
  })
  await check('a repeated Cash Send request returns the first send even at the daily limit; expired reservations stop counting', async () => {
    const { outflowToday } = await import('../../src/lib/compliance')
    const u3 = await mkUser('cashsend3'), a3 = await mkAccount(u3.id as number, 964)
    // The basic level: K1,000 per payment, K2,000 a day (the default for new customers is standard).
    await payload.update({ collection: 'users', id: u3.id, overrideAccess: true, depth: 0, context: { staffDecision: true }, data: { kycLevel: 'basic' } as never })
    await money.recordDeposit(payload, staffOf(teller), { accountId: a3.id, amountKwacha: 2100, method: 'cheque', externalReference: `CS-FUND3-${run}` })
    const mk = (amount: number, requestKey = randomUUID()) => money.createCashSend(payload, { ownerId: u3.id as number, accountId: a3.id as number, amount, pin: '4826', requestKey })
    const first = await mk(100_000)
    const key = randomUUID()
    const second = await mk(100_000, key) // K2,000 out today: the basic daily limit
    // A valid K10 send now goes over the basic K2,000 daily limit (the funds are there): it is the limit that refuses it.
    await assert.rejects(mk(1_000), /daily/i)
    const retry = await mk(100_000, key)
    assert.ok(retry.repeated && retry.reference === second.reference, 'the retry is recognised before the daily limit is applied')
    assert.equal(await outflowToday(payload, undefined, u3.id as number), 200_000)
    const d = await codeDoc(first.reference)
    await payload.update({ collection: 'holds', id: d.hold, overrideAccess: true, depth: 0, data: { expiresAt: new Date(Date.now() - 1_000).toISOString() } as never })
    await payload.update({ collection: 'cash-out-codes', id: d.id, overrideAccess: true, depth: 0, data: { expiresAt: new Date(Date.now() - 1_000).toISOString() } as never })
    assert.equal(await outflowToday(payload, undefined, u3.id as number), 100_000, 'an expired reservation no longer counts as outflow')
    assert.equal(await availableBalance(payload, undefined, a3.id), 110_000)
  })
  await check('payouts to a new or changed beneficiary follow the cooling-off limit; removing one cancels its schedules; a failed replacement keeps the original', async () => {
    const { payoutCoolingRefusal, retireBeneficiary, replaceBeneficiary } = await import('../../src/lib/beneficiaries')
    const now = new Date().toISOString(), old = new Date(Date.now() - 25 * 3_600_000).toISOString()
    assert.match(payoutCoolingRefusal({ createdAt: now }, 300_000) ?? '', /limited to/)
    assert.equal(payoutCoolingRefusal({ createdAt: now }, 100_000), null, 'small payments are not held back')
    assert.equal(payoutCoolingRefusal({ createdAt: old }, 300_000), null, 'after the cooling-off period the limit no longer applies')
    const b = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Scheduled person', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    const sched = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: sender.id, account: sAcc.id, toAccountNumber: oAcc.accountNumber, amount: 1_000, frequency: 'monthly', nextRunAt: new Date(Date.now() + 86_400_000).toISOString(), status: 'active' } as never })
    assert.equal(await retireBeneficiary(payload, sender.id as number, b), 1)
    assert.equal((await payload.findByID({ collection: 'scheduled-transfers', id: sched.id, overrideAccess: true, depth: 0 })).status, 'cancelled')
    const keep = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Bank person', kind: 'bank-account', country: 'ZA', bankCode: 'za-capitec', bankName: 'Capitec', bankAccountNumber: '1234567890' } as never })
    await assert.rejects(replaceBeneficiary(payload, keep.id, { owner: sender.id, name: 'x'.repeat(200), kind: 'bank-account', country: 'ZA', bankCode: 'za-fnb', bankName: 'FNB', bankAccountNumber: '12345678' }))
    const still = await payload.findByID({ collection: 'beneficiaries', id: keep.id, overrideAccess: true, depth: 0 })
    assert.ok(!still.removedAt, 'a failed replacement leaves the original active')
    // Changing a Manshya beneficiary's account cancels the schedules to the old account, in the same transaction.
    const m = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Moved person', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    const toOld = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: sender.id, account: sAcc.id, toAccountNumber: oAcc.accountNumber, amount: 1_000, frequency: 'monthly', nextRunAt: new Date(Date.now() + 86_400_000).toISOString(), status: 'active' } as never })
    const moved = await replaceBeneficiary(payload, m.id, { owner: sender.id, name: 'Moved person', kind: 'manshya', accountNumber: sAcc.accountNumber })
    assert.equal(moved.cancelledSchedules, 1)
    assert.equal((await payload.findByID({ collection: 'scheduled-transfers', id: toOld.id, overrideAccess: true, depth: 0 })).status, 'cancelled')
  })
  await check('a scheduled payment cancelled after the runner picked it up never runs and stays cancelled', async () => {
    const { runDueSchedules } = await import('../../src/lib/scheduled-transfers')
    const { retireBeneficiary } = await import('../../src/lib/beneficiaries')
    const b = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Due person', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    const sched = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: sender.id, account: sAcc.id, toAccountNumber: oAcc.accountNumber, amount: 1_000, frequency: 'monthly', nextRunAt: new Date(Date.now() - 60_000).toISOString(), status: 'active' } as never })
    const before = await balance(sAcc.id as number)
    // The beneficiary is removed right after the runner has listed the due schedules.
    const find = payload.find.bind(payload); let paused = false
    payload.find = (async (args: Parameters<typeof find>[0]) => { const r = await find(args); if (!paused && args.collection === 'scheduled-transfers') { paused = true; await retireBeneficiary(payload, sender.id as number, b) } return r }) as typeof payload.find
    let result: Awaited<ReturnType<typeof runDueSchedules>>
    try { result = await runDueSchedules(payload) } finally { payload.find = find }
    assert.ok(paused && result!.skipped >= 1)
    assert.equal(await balance(sAcc.id as number), before, 'no money moved')
    assert.equal((await payload.findByID({ collection: 'scheduled-transfers', id: sched.id, overrideAccess: true, depth: 0 })).status, 'cancelled')
  })
  await check('a Cash Send that was not paid out is refunded through the reversal: balance restored, code cancelled, sender told', async () => {
    const { postAdjustment, cashAccountOfPosting } = await import('../../src/lib/ledger')
    const r = await send(1_000)
    const d = await codeDoc(r.reference)
    const before = await balance(sAcc.id as number)
    await money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '4826', staff: opsS })
    assert.equal(await balance(sAcc.id as number), before - 1_000)
    // The production refund path: a full reversal of the payout; the Cash Send record and notice follow it.
    const ledgerReference = `WDR-${r.reference}`
    const contra = await cashAccountOfPosting(payload, undefined, ledgerReference)
    await postAdjustment(payload, undefined, { accountId: sAcc.id, kind: 'reversal', direction: 'credit', contra, amount: 1_000, reason: `Cash was not paid out (${r.reference})`, relatedReference: ledgerReference })
    await money.cashSendNotPaid(payload, { type: 'cash-code', ledgerReference, amount: 1_000 })
    assert.equal(await balance(sAcc.id as number), before, 'the sender is reimbursed')
    assert.equal((await codeDoc(r.reference)).status, 'cancelled')
    assert.ok((await payload.count({ collection: 'notifications', overrideAccess: true, where: { and: [{ owner: { equals: sender.id } }, { title: { equals: 'Cash Send not paid out' } }] } })).totalDocs >= 1)
  })
  await check('a Cash Send whose reservation ended never pays as an ordinary debit, even with the right code and PIN', async () => {
    const r = await send(1_000)
    const d = await codeDoc(r.reference)
    await payload.update({ collection: 'holds', id: d.hold, overrideAccess: true, depth: 0, data: { expiresAt: new Date(Date.now() - 1_000).toISOString() } as never })
    const before = await balance(sAcc.id as number)
    await assert.rejects(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '4826', staff: opsS }), /expired/)
    assert.equal(await balance(sAcc.id as number), before)
    assert.equal((await codeDoc(r.reference)).status, 'ready')
    await money.cancelCashCode(payload, { id: d.id, ownerId: sender.id as number })
  })
  await check('a duplicate beneficiary removal acts on nothing: it cannot cancel a schedule made after the first removal', async () => {
    const { retireBeneficiary } = await import('../../src/lib/beneficiaries')
    const b = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Twice removed', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    const stale = { ...b }
    assert.equal(await retireBeneficiary(payload, sender.id as number, b), 0)
    await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Saved again', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    const fresh = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: sender.id, account: sAcc.id, toAccountNumber: oAcc.accountNumber, amount: 1_000, frequency: 'monthly', nextRunAt: new Date(Date.now() + 86_400_000).toISOString(), status: 'active' } as never })
    assert.equal(await retireBeneficiary(payload, sender.id as number, stale), null)
    assert.equal((await payload.findByID({ collection: 'scheduled-transfers', id: fresh.id, overrideAccess: true, depth: 0 })).status, 'active')
  })
  await check('a scheduled payment whose schedule update fails after posting rolls back entirely; the next run pays once', async () => {
    const { runDueSchedules } = await import('../../src/lib/scheduled-transfers')
    // The receiving account becomes active with its first deposit.
    await money.recordDeposit(payload, staffOf(teller), { accountId: oAcc.id, amountKwacha: 10, method: 'cheque', externalReference: `CS-FUND-O-${run}` })
    const runAt = new Date(Date.now() - 60_000).toISOString()
    const sched = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: sender.id, account: sAcc.id, toAccountNumber: oAcc.accountNumber, amount: 1_500, frequency: 'monthly', nextRunAt: runAt, status: 'active' } as never })
    const [s0, o0] = [await balance(sAcc.id as number), await balance(oAcc.id as number)]
    const tx0 = (await payload.count({ collection: 'transactions', overrideAccess: true, where: { narrative: { like: 'Transfer to' } } })).totalDocs
    const update = payload.update.bind(payload); let failed = false
    payload.update = (async (args: Parameters<typeof update>[0]) => {
      if (!failed && args.collection === 'scheduled-transfers' && (args.data as { lastResult?: string }).lastResult === 'Sent') { failed = true; throw new Error('simulated failure after posting') }
      return update(args)
    }) as typeof payload.update
    let res: unknown
    try { res = await runDueSchedules(payload) } finally { payload.update = update }
    assert.ok(failed, `run ${JSON.stringify(res)}; schedule ${JSON.stringify((await payload.findByID({ collection: 'scheduled-transfers', id: sched.id, overrideAccess: true, depth: 0 })).lastResult)}`)
    assert.equal(await balance(sAcc.id as number), s0, 'the debit rolled back with the failed schedule update')
    assert.equal(await balance(oAcc.id as number), o0, 'the credit rolled back too')
    assert.equal((await payload.count({ collection: 'transactions', overrideAccess: true, where: { narrative: { like: 'Transfer to' } } })).totalDocs, tx0, 'no postings remain')
    await payload.update({ collection: 'scheduled-transfers', id: sched.id, overrideAccess: true, depth: 0, data: { nextRunAt: runAt, status: 'active', failures: 0 } as never })
    await runDueSchedules(payload)
    assert.equal(await balance(sAcc.id as number), s0 - 1_500, 'paid exactly once on the next run')
    await runDueSchedules(payload)
    assert.equal(await balance(sAcc.id as number), s0 - 1_500)
  })
  await check('a scheduled payment whose notice cannot be saved is still paid, once, and advances', async () => {
    const { runDueSchedules } = await import('../../src/lib/scheduled-transfers')
    const runAt = new Date(Date.now() - 60_000).toISOString()
    const sched = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: sender.id, account: sAcc.id, toAccountNumber: oAcc.accountNumber, amount: 1_200, frequency: 'weekly', nextRunAt: runAt, status: 'active' } as never })
    const s0 = await balance(sAcc.id as number)
    const create = payload.create.bind(payload); let failed = false
    payload.create = (async (args: Parameters<typeof create>[0]) => {
      if (!failed && args.collection === 'notifications' && (args.data as { title?: string }).title === 'Scheduled transfer sent') { failed = true; throw new Error('simulated notice failure') }
      return create(args)
    }) as typeof payload.create
    try { await runDueSchedules(payload) } finally { payload.create = create }
    assert.ok(failed)
    assert.equal(await balance(sAcc.id as number), s0 - 1_200, 'a notice outage never holds back the payment')
    const done = await payload.findByID({ collection: 'scheduled-transfers', id: sched.id, overrideAccess: true, depth: 0 })
    assert.equal(done.status, 'active'); assert.ok(!done.failures, 'not a failed payment'); assert.ok(new Date(done.nextRunAt).getTime() > Date.now(), 'advanced to next week')
    await runDueSchedules(payload)
    assert.equal(await balance(sAcc.id as number), s0 - 1_200, 'paid exactly once')
    await payload.update({ collection: 'scheduled-transfers', id: sched.id, overrideAccess: true, depth: 0, data: { status: 'cancelled' } as never })
  })
  await check('Cash Send notices are best effort: a notice that cannot be saved never undoes a PIN block, a payout or a refund', async () => {
    const { postAdjustment, cashAccountOfPosting } = await import('../../src/lib/ledger')
    const create = payload.create.bind(payload)
    const failNotices = () => { payload.create = (async (args: Parameters<typeof create>[0]) => { if (args.collection === 'notifications') throw new Error('simulated notice failure'); return create(args) }) as typeof payload.create }
    try {
      // Third wrong PIN while notices fail: the block and the released reservation still commit.
      const r = await send(1_000)
      const d = await codeDoc(r.reference)
      const avail = await availableBalance(payload, undefined, sAcc.id)
      failNotices()
      for (const pin of ['1111', '2222']) await assert.rejects(money.collectCashCode(payload, { id: d.id, code: r.code!, pin, staff: opsS }), /attempt/)
      await assert.rejects(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '3333', staff: opsS }), /blocked/)
      payload.create = create
      const blocked = await codeDoc(r.reference)
      assert.equal(blocked.status, 'blocked', 'the block persists although its notice failed'); assert.equal(blocked.pinFails, 3)
      assert.equal(await availableBalance(payload, undefined, sAcc.id), avail + 1_000, 'the reservation is released')
      await denied(money.collectCashCode(payload, { id: d.id, code: r.code!, pin: '4826', staff: opsS }))
      // A payout confirmed while notices fail: the helper returns normally and changes nothing.
      const p = await send(1_000)
      const pd = await codeDoc(p.reference)
      await money.collectCashCode(payload, { id: pd.id, code: p.code!, pin: '4826', staff: opsS })
      const paid = await balance(sAcc.id as number)
      failNotices()
      await money.cashSendDispensed(payload, { type: 'cash-code', ledgerReference: `WDR-${p.reference}`, amount: 1_000 })
      // The refund commits while notices fail; the code is still recorded as cancelled.
      const ledgerReference = `WDR-${p.reference}`
      const contra = await cashAccountOfPosting(payload, undefined, ledgerReference)
      await postAdjustment(payload, undefined, { accountId: sAcc.id, kind: 'reversal', direction: 'credit', contra, amount: 1_000, reason: `Cash was not paid out (${p.reference})`, relatedReference: ledgerReference })
      await money.cashSendNotPaid(payload, { type: 'cash-code', ledgerReference, amount: 1_000 })
      payload.create = create
      assert.equal(await balance(sAcc.id as number), paid + 1_000, 'the refund stands although its notice failed')
      assert.equal((await codeDoc(p.reference)).status, 'cancelled')
      // Even when the code record itself cannot be updated, the refund is already committed and the helper does not throw.
      const q = await send(1_000)
      const qd = await codeDoc(q.reference)
      await money.collectCashCode(payload, { id: qd.id, code: q.code!, pin: '4826', staff: opsS })
      const qPaid = await balance(sAcc.id as number)
      const qRef = `WDR-${q.reference}`
      await postAdjustment(payload, undefined, { accountId: sAcc.id, kind: 'reversal', direction: 'credit', contra: await cashAccountOfPosting(payload, undefined, qRef), amount: 1_000, reason: `Cash was not paid out (${q.reference})`, relatedReference: qRef })
      const update = payload.update.bind(payload)
      payload.update = (async (args: Parameters<typeof update>[0]) => { if (args.collection === 'cash-out-codes') throw new Error('simulated code failure'); return update(args) }) as typeof payload.update
      try { await money.cashSendNotPaid(payload, { type: 'cash-code', ledgerReference: qRef, amount: 1_000 }) } finally { payload.update = update }
      assert.equal(await balance(sAcc.id as number), qPaid + 1_000, 'the refund never depends on the code record')
      // The code still says collected, but the customer sees it as cancelled because its ATM payout was reversed.
      const term = await mkAtm(`CS${run}`.slice(0, 12))
      await payload.create({ collection: 'atm-transactions', overrideAccess: true, data: { reference: `ATM-${q.reference}`, terminal: term.id, type: 'cash-code', status: 'reversed', account: sAcc.id, owner: sender.id, amount: 1_000, ledgerReference: qRef } as never })
      const stuck = await codeDoc(q.reference)
      assert.equal(stuck.status, 'collected')
      assert.deepEqual(await money.cashSendShown(payload, [{ status: stuck.status, reference: q.reference, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }]), ['cancelled'])
      // A second not-paid call never tells the sender twice.
      const notices = async () => (await payload.count({ collection: 'notifications', overrideAccess: true, where: { and: [{ owner: { equals: sender.id } }, { title: { equals: 'Cash Send not paid out' } }] } })).totalDocs
      const n0 = await notices()
      await money.cashSendNotPaid(payload, { type: 'cash-code', ledgerReference, amount: 1_000 })
      assert.equal(await notices(), n0, 'the notice is sent only by the call that recorded the cancellation')
    } finally { payload.create = create }
  })
  await check('a scheduled payment cannot be created for a beneficiary removed or changed meanwhile', async () => {
    const { createSchedule } = await import('../../src/lib/beneficiaries')
    const b = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Racing person', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    const data = { owner: sender.id as number, account: sAcc.id as number, toAccountNumber: oAcc.accountNumber!, amount: 1_000, frequency: 'monthly' as const, nextRunAt: new Date(Date.now() + 86_400_000).toISOString() }
    const count = async () => (await payload.count({ collection: 'scheduled-transfers', overrideAccess: true, where: { and: [{ owner: { equals: sender.id } }, { status: { equals: 'active' } }] } })).totalDocs
    const before = await count()
    // The beneficiary is removed after the request's own check, just before the schedule transaction re-reads it.
    await payload.update({ collection: 'beneficiaries', id: b.id, overrideAccess: true, depth: 0, data: { removedAt: new Date().toISOString() } as never })
    await assert.rejects(createSchedule(payload, data, b.id), /changed or removed/)
    const foreign = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: otherUser.id, name: 'Not yours', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    await assert.rejects(createSchedule(payload, data, foreign.id), /changed or removed/, "another customer's beneficiary is refused")
    assert.equal(await count(), before, 'no schedule was created')
    // Own-account schedules need no beneficiary.
    const own = await createSchedule(payload, { ...data, toAccountNumber: oAcc.accountNumber! }, null)
    assert.equal(own.status, 'active')
    await payload.update({ collection: 'scheduled-transfers', id: own.id, overrideAccess: true, depth: 0, data: { status: 'cancelled' } as never })
  })
  await check('a failing failure notice never stops the scheduled run: the failure is recorded and later schedules still pay', async () => {
    const { runDueSchedules } = await import('../../src/lib/scheduled-transfers')
    const runAt = new Date(Date.now() - 60_000).toISOString()
    const poor = await mkUser('schedpoor'), poorAcc = await mkAccount(poor.id as number, 83)
    await postDeposit(payload, undefined, { accountId: poorAcc.id, amount: 100, method: 'cash', externalReference: `sched-poor-${run}` })
    const unfunded = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: poor.id, account: poorAcc.id, toAccountNumber: oAcc.accountNumber, amount: 900_000, frequency: 'monthly', nextRunAt: new Date(Date.now() - 120_000).toISOString(), status: 'active' } as never })
    const payable = await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: sender.id, account: sAcc.id, toAccountNumber: oAcc.accountNumber, amount: 1_100, frequency: 'once', nextRunAt: runAt, status: 'active' } as never })
    const s0 = await balance(sAcc.id as number)
    const create = payload.create.bind(payload); let failed = false
    payload.create = (async (args: Parameters<typeof create>[0]) => { if (args.collection === 'notifications' && (args.data as { title?: string }).title === 'Scheduled transfer not sent') { failed = true; throw new Error('simulated notice failure') } return create(args) }) as typeof payload.create
    // The runner's due list is ordered so the unfunded schedule comes first: the payable one must run after its failure.
    const find = payload.find.bind(payload); let ordered = false
    payload.find = (async (args: Parameters<typeof find>[0]) => {
      const res = await find(args)
      if (!ordered && args.collection === 'scheduled-transfers' && !args.req) { ordered = true; const rank = (d: { id: unknown }) => String(d.id) === String(unfunded.id) ? 0 : String(d.id) === String(payable.id) ? 1 : 2; res.docs.sort((x, y) => rank(x) - rank(y)) }
      return res
    }) as typeof payload.find
    try { await runDueSchedules(payload) } finally { payload.create = create; payload.find = find }
    assert.ok(ordered, 'the due list was ordered')
    assert.ok(failed, 'the failure notice was attempted')
    const u = await payload.findByID({ collection: 'scheduled-transfers', id: unfunded.id, overrideAccess: true, depth: 0 })
    assert.equal(u.failures, 1, 'the failure is recorded although its notice failed'); assert.ok(u.lastResult && u.lastResult !== 'Sent')
    assert.equal(await balance(sAcc.id as number), s0 - 1_100, 'the next schedule still paid')
    assert.equal((await payload.findByID({ collection: 'scheduled-transfers', id: payable.id, overrideAccess: true, depth: 0 })).status, 'completed')
    await payload.update({ collection: 'scheduled-transfers', id: unfunded.id, overrideAccess: true, depth: 0, data: { status: 'cancelled' } as never })
  })
  await check("removing a beneficiary keeps schedules still authorised another way: the customer's own account, or a duplicate entry", async () => {
    const { retireBeneficiary } = await import('../../src/lib/beneficiaries')
    const me = await mkUser('benkeep'), them = await mkUser('benkeep2')
    const from = await mkAccount(me.id as number, 84), theirs = await mkAccount(them.id as number, 85)
    const mine = await payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mkAccountNumber(86), owner: me.id, status: 'approved', type: 'Savings' } as never })
    const sched = (to: string) => payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: me.id, account: from.id, toAccountNumber: to, amount: 1_000, frequency: 'monthly', nextRunAt: new Date(Date.now() + 86_400_000).toISOString(), status: 'active' } as never })
    const status = async (id: number | string) => (await payload.findByID({ collection: 'scheduled-transfers', id, overrideAccess: true, depth: 0 })).status
    const legacy = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: me.id, name: 'Me (old release)', kind: 'manshya', accountNumber: mine.accountNumber } as never })
    const ownSched = await sched(mine.accountNumber!)
    assert.equal(await retireBeneficiary(payload, me.id as number, legacy), 0)
    assert.equal(await status(ownSched.id), 'active', 'an own-account schedule is kept')
    const d1 = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: me.id, name: 'Dup one', kind: 'manshya', accountNumber: theirs.accountNumber } as never })
    const d2 = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: me.id, name: 'Dup two', kind: 'manshya', accountNumber: theirs.accountNumber } as never })
    const dupSched = await sched(theirs.accountNumber!)
    assert.equal(await retireBeneficiary(payload, me.id as number, d1), 0, 'another entry still authorises the account')
    assert.equal(await status(dupSched.id), 'active')
    assert.equal(await retireBeneficiary(payload, me.id as number, d2), 1, 'removing the last entry cancels it')
    assert.equal(await status(dupSched.id), 'cancelled')
  })
  await check("each loan is listed with the account its repayments come from", async () => {
    const { customerLoans } = await import('../../src/lib/loan-list')
    const loans = await customerLoans(payload, { ...alice, collection: 'users' } as never)
    const l = loans.find(x => x.reference === `LNP-${run}`)
    assert.ok(l, 'the loan is listed')
    assert.equal(l!.accountNumber, a.accountNumber, "the loan's own linked account")
    assert.ok(!(await customerLoans(payload, { ...bob, collection: 'users' } as never)).some(x => x.reference === `LNP-${run}`), "another customer's loan is never listed")
  })
  await check('app amounts follow the server rule: malformed refused, limits inclusive, thousands commas accepted', async () => {
    const { amountProblem, parseKwacha } = await import('../../src/lib/money')
    for (const bad of ['-10', '10.999', '1.2.3', 'K10', '', ' ', '1,50', '12,34,567']) assert.equal(amountProblem(bad, 100), 'Invalid amount', bad)
    assert.equal(amountProblem('10', 1_000, 500_000), undefined, 'the minimum itself is accepted')
    assert.equal(amountProblem('5000', 1_000, 500_000), undefined, 'the maximum itself is accepted')
    assert.match(amountProblem('9.99', 1_000, 500_000)!, /^Minimum K 10\.00$/)
    assert.match(amountProblem('5000.01', 1_000, 500_000)!, /^Maximum K 5,000\.00$/)
    assert.equal(amountProblem('1,250.50', 100), undefined); assert.equal(parseKwacha('1,250.50'), 125_050, 'what the server will debit')
  })
  await check('the App PIN lockout error is 401 and tells the customer how to restore the protection', async () => {
    const { appPinLockedError, APP_PIN_LOCKED_MESSAGE } = await import('../../src/lib/app-pin')
    const e = appPinLockedError()
    assert.equal(e.status, 401)
    assert.equal(e.message, APP_PIN_LOCKED_MESSAGE)
    assert.match(e.message, /Sign in with your password/); assert.match(e.message, /set a new App PIN under Security/)
  })
  await check('customer confirmations are short and reveal nothing beyond the request', async () => {
    const { messages } = await import('../../src/lib/customer-messages')
    assert.equal(messages.resetCodeSent, 'If the email is registered, a code was sent.', 'never says whether the email exists')
    assert.equal(messages.billPending('BIL-1', 'ZESCO'), 'Payment BIL-1 to ZESCO pending.')
    assert.equal(messages.loanReceived('LN-1'), 'Application LN-1 received.')
    assert.equal(messages.accountRequested('Business'), 'Business account requested.')
    assert.equal(messages.scheduled, 'Scheduled.')
    assert.equal(messages.cashSendExists('CS-1'), 'Cash Send CS-1 already exists. Lost the code? Cancel it and send again.')
    assert.equal(messages.withdrawalPending('WD-1'), 'Withdrawal WD-1 pending.')
    // The code-repeat path that uses the Cash Send message never carries the code itself.
    for (const m of [messages.cashSendExists('CS-1'), messages.withdrawalPending('WD-1')]) assert.ok(!/\d{10}/.test(m))
  })
  await check('business directors are server-owned: a customer cannot add or change them, staff see what was requested', async () => {
    const { checkDirectors } = await import('../../src/lib/directors')
    const owner = await mkUser('bizdir')
    const { directors } = checkDirectors([{ fullName: 'Mary Banda', idNumber: '123456/78/1', phone: '+260971234567' }])
    const biz = await payload.create({ collection: 'accounts', overrideAccess: true, depth: 0, context: { ledger: true }, data: { accountNumber: mkAccountNumber(87), owner: owner.id, type: 'Business', status: 'pending-approval', businessName: 'Banda Trading', registrationNumber: 'PACRA-1234', directors } as never })
    assert.equal((biz as unknown as { directors: unknown[] }).directors.length, 1)
    const asOwner = { ...owner, collection: 'users' } as never
    await payload.update({ collection: 'accounts', id: biz.id, overrideAccess: false, user: asOwner, depth: 0, data: { directors: [{ fullName: 'Someone Else', idNumber: 'ZZ999999' }] } as never }).catch(() => null)
    const after = await payload.findByID({ collection: 'accounts', id: biz.id, overrideAccess: true, depth: 0 }) as unknown as { directors: { fullName: string; idNumber: string }[] }
    assert.deepEqual(after.directors.map(d => [d.fullName, d.idNumber]), [['Mary Banda', '123456/78/1']], 'the customer cannot rewrite the directors')
    // Operations staff may update accounts, but the directors field itself stays as the customer requested it.
    const ops = await mkAdmin('operations', 'ops-dir')
    await payload.update({ collection: 'accounts', id: biz.id, overrideAccess: false, user: { ...ops, collection: 'admins' } as never, depth: 0, data: { directors: [{ fullName: 'Changed By Staff', idNumber: 'YY888888' }] } as never }).catch(() => null)
    const afterOps = await payload.findByID({ collection: 'accounts', id: biz.id, overrideAccess: true, depth: 0 }) as unknown as { directors: { fullName: string }[] }
    assert.deepEqual(afterOps.directors.map(d => d.fullName), ['Mary Banda'], 'field-level protection holds for staff too')
    // Staff without a customer duty (HR) cannot read the account at all, so not its directors' ID numbers either.
    const hr = await mkAdmin('hr', 'hr-dir')
    await denied(payload.findByID({ collection: 'accounts', id: biz.id, overrideAccess: false, user: { ...hr, collection: 'admins' } as never, depth: 0 }))
    const opsView = await payload.findByID({ collection: 'accounts', id: biz.id, overrideAccess: false, user: { ...ops, collection: 'admins' } as never, depth: 0 }) as unknown as { directors?: unknown[] }
    assert.equal(opsView.directors?.length, 1, 'operations staff, who approve accounts, can')
    const seen = await payload.findByID({ collection: 'accounts', id: biz.id, overrideAccess: false, user: asOwner, depth: 0 }) as unknown as { directors: unknown[] }
    assert.equal(seen.directors.length, 1, 'the owner sees what was requested')
  })
  await check('another account is requested only by the customer who opened the form, with every director saved', async () => {
    const { openAccount } = await import('../../src/lib/account-open')
    const me = await mkUser('openbiz'), other = await mkUser('openbiz2')
    await mkAccount(me.id as number, 88)
    const meUser = await payload.findByID({ collection: 'users', id: me.id, overrideAccess: true, depth: 0 })
    const confirmed: string[] = []
    const okPassword = async () => { confirmed.push('checked') }
    const base = { type: 'Business', businessName: 'Banda Trading', registrationNumber: 'PACRA-4321', directors: [{ fullName: 'Mary Banda', idNumber: '123456/78/1', phone: '' }, { fullName: 'John Phiri', idNumber: 'ZN7654321' }] }
    const stale = await openAccount(payload, meUser, { ...base }, okPassword)
    assert.equal(stale.status, 400, 'a form without the customer id must reload'); assert.equal(stale.body.reload, true)
    const wrong = await openAccount(payload, meUser, { ...base, customerId: other.id }, okPassword)
    assert.equal(wrong.status, 409); assert.equal(wrong.body.wrongCustomer, true)
    assert.equal(confirmed.length, 0, 'refused before the password is even checked')
    const ok = await openAccount(payload, meUser, { ...base, customerId: me.id }, okPassword)
    assert.equal(ok.status, 200, String(ok.body.error)); assert.equal(ok.body.directors, 2, 'the app is told how many directors were saved')
    const saved = await payload.find({ collection: 'accounts', overrideAccess: true, depth: 0, where: { accountNumber: { equals: ok.body.accountNumber as string } } })
    assert.deepEqual((saved.docs[0] as unknown as { directors: { idNumber: string }[] }).directors.map(d => d.idNumber), ['123456/78/1', 'ZN7654321'])
    const dupId = await openAccount(payload, meUser, { ...base, type: 'Business', customerId: me.id, directors: [{ fullName: 'A Person', idNumber: '123456781' }, { fullName: 'B Person', idNumber: '123456/78/1' }] }, okPassword)
    assert.equal(dupId.status, 400, 'the same NRC twice is refused')
  })
  await check('Mastercard Processing (sandbox): staff issue orders the card, every status change is made there first, failures change nothing', async () => {
    const fakeLib = await import('../helpers/mastercard-fake.mjs') as unknown as { makeKeys: () => Record<string, unknown>; sandboxEnv: (k: unknown) => Record<string, string>; fakeMastercard: (j: unknown, k: unknown, r: unknown) => { fetch: typeof fetch; calls: { method: string; path: string; body: Record<string, unknown> }[] }; sandboxRoutes: (m: string, p: string, b: unknown) => unknown }
    const jweLib = await import('../../src/lib/mastercard/jwe')
    const { setMastercardFetch } = await import('../../src/lib/mastercard/client')
    const keys = fakeLib.makeKeys()
    const saved: Record<string, string | undefined> = {}
    const env = { ...fakeLib.sandboxEnv(keys), CARD_PROCESSOR: 'mastercard-processing-sandbox', NODE_ENV: 'test' }
    for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v }
    let down = false
    const fake = fakeLib.fakeMastercard(jweLib, keys, (m: string, p: string, b: unknown) => down ? { status: 503, body: { Errors: { Error: [{ ReasonCode: 'SERVICE_UNAVAILABLE', Description: 'Down.' }] } } } : fakeLib.sandboxRoutes(m, p, b))
    setMastercardFetch(fake.fetch)
    try {
      const holder = await mkUser('mccard'), acc = await mkAccount(holder.id as number, 89)
      const ops = await mkAdmin('operations', 'mc-ops')
      const asOps = { ...ops, collection: 'admins' } as never
      const mkCard = (network: string, n: string) => payload.create({ collection: 'cards', overrideAccess: true, depth: 0, data: { reference: `CARD-MC${n}-${run}`.slice(0, 40), owner: holder.id, account: acc.id, status: 'requested', network } as never })
      // A Visa request cannot be issued by a Mastercard-only programme.
      const visa = await mkCard('visa', 'V')
      await assert.rejects(payload.update({ collection: 'cards', id: visa.id, overrideAccess: false, user: asOps, depth: 0, data: { status: 'issued' } as never }), /issues mastercard cards only/)
      // Staff mark a Mastercard request issued: no digits typed; the processor supplies reference, last 4 and expiry.
      const card = await mkCard('mastercard', 'A')
      const issued = await payload.update({ collection: 'cards', id: card.id, overrideAccess: false, user: asOps, depth: 0, data: { status: 'issued' } as never })
      assert.equal(issued.status, 'issued'); assert.equal(issued.last4, '5330'); assert.equal(issued.expiry, '04/30')
      assert.match(String(issued.processorRef), /^mpc:40000\.60001\.70001:CARD-MCA/)
      assert.deepEqual(fake.calls.map(c => `${c.method} ${c.path.split('/core')[1]}`), ['POST /clients', 'POST /accounts', 'POST /cards', 'GET /cards/70001'])
      assert.equal((fake.calls[0].body as { clientNumber: string }).clientNumber, `MNS_${holder.id}`)
      // A second card on the same account reuses the customer's client and account contract.
      fake.calls.length = 0
      const second = await mkCard('mastercard', 'B')
      await payload.update({ collection: 'cards', id: second.id, overrideAccess: false, user: asOps, depth: 0, data: { status: 'issued' } as never })
      assert.deepEqual(fake.calls.map(c => `${c.method} ${c.path.split('/core')[1]}`), ['POST /cards', 'GET /cards/70001'])
      // The customer activates and blocks (as the banking actions do): Mastercard first.
      fake.calls.length = 0
      await payload.update({ collection: 'cards', id: card.id, overrideAccess: true, depth: 0, data: { status: 'active' } as never })
      await payload.update({ collection: 'cards', id: card.id, overrideAccess: true, depth: 0, data: { status: 'blocked' } as never })
      assert.deepEqual(fake.calls.map(c => [c.path.split('/core')[1], c.body]), [['/cards/70001/active', { activated: true }], ['/cards/70001/status', { statusCode: '05', reason: 'Manshya: active to blocked' }]])
      // Mastercard unavailable: the change is refused and nothing changes in Manshya.
      down = true
      await assert.rejects(payload.update({ collection: 'cards', id: card.id, overrideAccess: true, depth: 0, data: { status: 'active' } as never }), /did not confirm/)
      assert.equal((await payload.findByID({ collection: 'cards', id: card.id, overrideAccess: true, depth: 0 })).status, 'blocked')
      const third = await mkCard('mastercard', 'C')
      await assert.rejects(payload.update({ collection: 'cards', id: third.id, overrideAccess: false, user: asOps, depth: 0, data: { status: 'issued' } as never }), /did not confirm/)
      const after = await payload.findByID({ collection: 'cards', id: third.id, overrideAccess: true, depth: 0 })
      assert.equal(after.status, 'requested'); assert.ok(!after.processorRef && !after.last4, 'a failed order records nothing')
    } finally {
      setMastercardFetch(null)
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    }
  })
  await check('Mastercard Processing (sandbox): physical card ordered once, field not writable by customers, STIP balance is spendable funds and moves no money', async () => {
    const fakeLib = await import('../helpers/mastercard-fake.mjs') as unknown as { makeKeys: () => Record<string, unknown>; sandboxEnv: (k: unknown) => Record<string, string>; fakeMastercard: (j: unknown, k: unknown, r: unknown) => { fetch: typeof fetch; calls: { method: string; path: string; body: unknown }[] } }
    const jweLib = await import('../../src/lib/mastercard/jwe')
    const { setMastercardFetch } = await import('../../src/lib/mastercard/client')
    const { syncStipBalances } = await import('../../src/lib/stip-sync')
    const { availableBalance, postDeposit: dep } = await import('../../src/lib/ledger')
    const keys = fakeLib.makeKeys()
    const saved: Record<string, string | undefined> = {}
    const env = { ...fakeLib.sandboxEnv(keys), CARD_PROCESSOR: 'mastercard-processing-sandbox', NODE_ENV: 'test', MASTERCARD_CURRENCY: 'ZMW' }
    for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v }
    const stip: { path: string; body: { balanceAmount: number; balanceCurrency: string } }[] = []
    const fake = fakeLib.fakeMastercard(jweLib, keys, (m: string, p: string, b: { balanceAmount: number; balanceCurrency: string }) => { if (p.endsWith('/stip-balance')) { stip.push({ path: p, body: b }); return { status: 204 } } return undefined })
    setMastercardFetch(fake.fetch)
    try {
      const holder = await mkUser('mcphys'), acc = await mkAccount(holder.id as number, 971)
      const frozenOwner = await mkUser('mcfrozen'), frozen = await mkAccount(frozenOwner.id as number, 972)
      await payload.update({ collection: 'accounts', id: acc.id, overrideAccess: true, context: { ledger: true }, data: { status: 'active' } as never })
      await dep(payload, undefined, { accountId: acc.id, amount: 25_000, method: 'cash', externalReference: `STIP-${run}` })
      const card = await payload.create({ collection: 'cards', overrideAccess: true, depth: 0, data: { reference: `CARD-PH-${run}`.slice(0, 40), owner: holder.id, account: acc.id, status: 'active', network: 'mastercard', processorRef: `mpc:41000.61${Number(String(run).replace(/\D/g, "").slice(-3) || 1)}.71001`, last4: '5330', expiry: '04/30' } as never })
      await payload.create({ collection: 'cards', overrideAccess: true, depth: 0, data: { reference: `CARD-FZ-${run}`.slice(0, 40), owner: frozenOwner.id, account: frozen.id, status: 'active', network: 'mastercard', processorRef: `mpc:41001.62${Number(String(run).replace(/\D/g, "").slice(-3) || 1)}.71002`, last4: '1111', expiry: '04/30' } as never })
      // A customer cannot mark (or clear) a physical order through the API.
      const asHolder = { ...holder, collection: 'users' } as never
      await payload.update({ collection: 'cards', id: card.id, overrideAccess: false, user: asHolder, depth: 0, data: { physicalOrderedAt: '2026-01-01T00:00:00.000Z' } as never }).catch(() => null)
      assert.ok(!(await payload.findByID({ collection: 'cards', id: card.id, overrideAccess: true, depth: 0 })).physicalOrderedAt, 'customer set physicalOrderedAt')
      // Two concurrent order claims: exactly one wins (the banking action claims before calling the processor).
      const { claimPhysicalOrder, releasePhysicalOrder } = await import('../../src/lib/card-physical')
      const claims = await Promise.all([claimPhysicalOrder(payload, card.id as number), claimPhysicalOrder(payload, card.id as number), claimPhysicalOrder(payload, card.id as number)])
      assert.equal(claims.filter(Boolean).length, 1, 'physical card claimed twice')
      assert.ok((await payload.findByID({ collection: 'cards', id: card.id, overrideAccess: true, depth: 0 })).physicalOrderedAt)
      // A refused order gives the claim back; it can then be claimed again, once.
      await releasePhysicalOrder(payload, card.id as number)
      assert.equal((await Promise.all([claimPhysicalOrder(payload, card.id as number), claimPhysicalOrder(payload, card.id as number)])).filter(Boolean).length, 1)
      // STIP: the active account gets its spendable balance, the not-active account gets zero; balances do not change.
      const before = await balance(acc.id as number)
      const r = await syncStipBalances(payload)
      assert.equal(r.failed, 0)
      const mine = stip.find(x => x.path.endsWith(`/accounts/61${Number(String(run).replace(/\D/g, "").slice(-3) || 1)}/stip-balance`)), theirs = stip.find(x => x.path.endsWith(`/accounts/62${Number(String(run).replace(/\D/g, "").slice(-3) || 1)}/stip-balance`))
      assert.ok(mine && theirs, 'STIP not sent for both accounts')
      assert.equal(mine!.body.balanceAmount, (await availableBalance(payload, undefined, acc.id)) / 100)
      assert.equal(mine!.body.balanceCurrency, 'ZMW')
      assert.equal(theirs!.body.balanceAmount, 0)
      assert.equal(await balance(acc.id as number), before)
      // Without Debit keys the job does nothing.
      delete process.env.MASTERCARD_DEBIT_ENCRYPTION_CERT
      stip.length = 0
      assert.ok((await syncStipBalances(payload)).skipped)
      assert.equal(stip.length, 0)
    } finally {
      setMastercardFetch(null)
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    }
  })
  await check('Multi-currency: rand and kwacha are separate books; a cross-currency transfer uses an approved rate and balances in each currency', async () => {
    const { quote } = await import('../../src/lib/fx-rates')
    const { trialBalance, reconcile: rec } = await import('../../src/lib/gl')
    const comp = await import('../../src/lib/compliance')
    const { createHeldRequest } = await import('../../src/lib/ledger')
    // Refused deliberately (4xx) and for the stated reason.
    const deniedWith = async (p: Promise<unknown>, reason: RegExp) => {
      try { await p } catch (e) {
        const err = e as { status?: number; message?: string }
        assert.ok(typeof err.status === 'number' && err.status >= 400 && err.status < 500, `unexpected error: ${err.status} ${err.message}`)
        assert.match(String(err.message), reason)
        return
      }
      throw new Error(`was allowed, expected a refusal matching ${reason}`)
    }
    const savedEnv = { zm: process.env.ACCOUNT_CURRENCIES_ZM }
    const asStaff = (a: { id: number | string }) => ({ ...a, collection: 'admins' }) as never
    const t1 = await mkAdmin('treasury', 'fx-maker'), t2 = await mkAdmin('treasury', 'fx-checker'), ops = await mkAdmin('operations', 'fx-ops')
    // A Zambian customer may not hold rand until it is allowed for Zambia; then they may.
    const zm = await mkUser('fxzm')
    const zmw = await mkAccount(zm.id as number, 973)
    await deniedWith(payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mkAccountNumber(974), owner: zm.id, status: 'approved', type: 'Savings', currency: 'ZAR' } as never }), /not available to customers in Zambia/)
    process.env.ACCOUNT_CURRENCIES_ZM = 'ZMW,ZAR'
    try {
      const zar = await payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mkAccountNumber(974), owner: zm.id, status: 'approved', type: 'Everyday', currency: 'ZAR' } as never })
      assert.equal(zar.currency, 'ZAR')
      // One account of each type per currency: a second rand Everyday is refused; the kwacha Everyday is separate.
      await deniedWith(payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mkAccountNumber(975), owner: zm.id, status: 'approved', type: 'Everyday', currency: 'ZAR' } as never }), /already have an Everyday account in ZAR/)
      // Rand money in by bank transfer lands in the rand book; kwacha cash cannot touch a rand account.
      await deniedWith(postDeposit(payload, undefined, { accountId: zar.id, amount: 10_000, method: 'cash', externalReference: `fx-cash-${run}` }), /kwacha accounts only/)
      assert.equal(await balance(zar.id as number), 0, 'refused cash moved no money')
      await postDeposit(payload, undefined, { accountId: zar.id, amount: 500_000, method: 'bank-transfer', externalReference: `fx-zar-${run}` })
      await postDeposit(payload, undefined, { accountId: zmw.id, amount: 20_000, method: 'cash', externalReference: `fx-zmw-${run}` })
      const dep = (await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, where: { 'lines.customerAccount': { equals: zar.id } } })).docs
      assert.ok(dep.length >= 1 && dep.every(j => j.currency === 'ZAR'), 'rand deposit journal not in ZAR')
      // Rand services that need kwacha partners are refused before anything is reserved.
      await deniedWith(payload.create({ collection: 'cards', overrideAccess: true, data: { reference: `CARD-ZAR-${run}`.slice(0, 40), owner: zm.id, account: zar.id, status: 'requested', network: 'visa' } as never }), /kwacha accounts only/)
      await deniedWith(payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `LN-ZAR-${run}`, owner: zm.id, account: zar.id, amount: 100_000, termMonths: 6, purpose: 'other', status: 'pending' } as never }), /kwacha accounts only/)
      await deniedWith(createHeldRequest(payload, { collection: 'bill-payments', accountId: zar.id, amount: 1_000, reference: `BP-ZAR-${run}`, data: { owner: zm.id } }), /kwacha accounts only/)

      // No approved rate yet: a transfer between currencies is refused and nothing moves.
      const send = (amount: number, key: string, to = zmw.accountNumber) => postTransfer(payload, { fromAccountNumber: zar.accountNumber, toAccountNumber: to, amount, narrative: 'fx', idempotencyKey: key, ownerId: zm.id as number })
      await deniedWith(send(100_000, `fx-none-${run}`), /not available right now/)
      // Maker-checker: a treasury officer proposes, the same officer cannot approve, a non-treasury officer cannot either.
      const proposed = await payload.create({ collection: 'fx-rates', overrideAccess: false, user: asStaff(t1), data: { from: 'ZAR', to: 'ZMW', rate: '1.3625', feeBps: 50, feeMinimumMajor: 10, source: `Test dealing bank ${run}` } as never })
      assert.equal(proposed.status, 'proposed'); assert.equal(proposed.feeMinimum, 1_000)
      await deniedWith(payload.update({ collection: 'fx-rates', id: proposed.id, overrideAccess: false, user: asStaff(t1), data: { status: 'approved' } as never }), /different treasury officer/)
      await denied(payload.update({ collection: 'fx-rates', id: proposed.id, overrideAccess: false, user: asStaff(ops), data: { status: 'approved' } as never }))
      await deniedWith(send(100_000, `fx-pending-${run}`), /not available right now/)
      const approved = await payload.update({ collection: 'fx-rates', id: proposed.id, overrideAccess: false, user: asStaff(t2), data: { status: 'approved', rate: '99' } as never })
      assert.equal(approved.status, 'approved'); assert.equal(approved.rate, '1.3625', 'the rate cannot change at approval')
      await deniedWith(payload.update({ collection: 'fx-rates', id: proposed.id, overrideAccess: false, user: asStaff(t1), data: { status: 'rejected', decisionNote: 'changed my mind' } as never }), /already been decided/)
      await denied(payload.delete({ collection: 'fx-rates', id: proposed.id, overrideAccess: false, user: asStaff(t2) }))

      // R1,000.00 at 1.3625, fee 0.5% with a R10.00 minimum: fee R10.00 (0.5% is R5.00), debit R1,010.00, credit K1,362.50.
      const expected = { fee: 1_000, debitAmount: 101_000, receiveAmount: 136_250 }
      const q = quote({ from: 'ZAR', to: 'ZMW', rate: '1.3625', feeBps: 50, feeMinimum: 1_000 }, 100_000)
      assert.deepEqual({ fee: q.fee, debitAmount: q.debitAmount, receiveAmount: q.receiveAmount }, expected)
      const before = { zar: await balance(zar.id as number), zmw: await balance(zmw.id as number) }
      const r = await send(100_000, `fx-ok-${run}`)
      assert.equal(await balance(zar.id as number), before.zar - expected.debitAmount)
      assert.equal(await balance(zmw.id as number), before.zmw + expected.receiveAmount)
      assert.equal(r.transaction.fx?.rate, '1.3625'); assert.equal(r.transaction.fx?.receivedAmount, expected.receiveAmount); assert.equal(r.transaction.fx?.rateReference, approved.reference)
      // Two journals, one per currency, each balanced, joined through FX position (1970); the fee is FX income in rand.
      const legs = (await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, where: { groupId: { equals: r.transaction.groupId } } })).docs
      assert.equal(legs.length, 2)
      const zarLeg = legs.find(j => j.currency === 'ZAR')!, zmwLeg = legs.find(j => j.currency === 'ZMW')!
      const net = (j: typeof zarLeg, code: string) => (j.lines ?? []).filter(l => l.code === code).reduce((n, l) => n + (l.debit ?? 0) - (l.credit ?? 0), 0)
      assert.equal(net(zarLeg, '2010'), expected.debitAmount); assert.equal(net(zarLeg, '1970'), -100_000); assert.equal(net(zarLeg, '4300'), -1_000)
      assert.equal(net(zmwLeg, '1970'), expected.receiveAmount); assert.equal(net(zmwLeg, '2010'), -expected.receiveAmount)
      // A retried request does not move money twice.
      const again = await send(100_000, `fx-ok-${run}`)
      assert.equal(again.repeated, true); assert.equal(await balance(zar.id as number), before.zar - expected.debitAmount)
      // Each book balances on its own and reconciles against customer balances in its currency.
      for (const c of ['ZMW', 'ZAR'] as const) { const tb = await trialBalance(payload, undefined, c); assert.equal(tb.totalDebits, tb.totalCredits, `${c} trial balance`) }
      const recon = await rec(payload)
      const failed = recon.checks.filter(c => !c.ok && !/cut-over/.test(c.name)).map(c => c.name)
      assert.deepEqual(failed, [], `reconciliation failed: ${failed.join('; ')}`)
      assert.ok(recon.checks.some(c => c.name.startsWith('ZAR Everyday')))
      // KYC outflow is counted per currency: the rand transfer does not use up kwacha headroom.
      assert.equal(await comp.outflowToday(payload, undefined, zm.id as number, undefined, 'ZMW'), 0)
      // An approved rate is only usable for FX_RATE_MAX_AGE_HOURS.
      process.env.FX_RATE_MAX_AGE_HOURS = '1'
      await payload.db.updateOne({ collection: 'fx-rates', id: proposed.id, data: { decidedAt: new Date(Date.now() - 2 * 3_600_000).toISOString() } as never })
      await deniedWith(send(100_000, `fx-stale-${run}`), /not available right now/)
    } finally {
      delete process.env.FX_RATE_MAX_AGE_HOURS
      if (savedEnv.zm === undefined) delete process.env.ACCOUNT_CURRENCIES_ZM; else process.env.ACCOUNT_CURRENCIES_ZM = savedEnv.zm
    }
  })
  await check('Account restrictions: two people to place and to lift; a hold blocks the stated direction only, corrections still post; held or rand accounts never take gateway kwacha', async () => {
    const gw = await import('../../src/lib/payment-gateway')
    const { createHeldRequest, postAdjustment: adj } = await import('../../src/lib/ledger')
    const asStaff = (a: { id: number | string }) => ({ ...a, collection: 'admins' }) as never
    const refusedWith = async (p: Promise<unknown>, reason: RegExp) => {
      try { await p } catch (e) { const err = e as { status?: number; message?: string }; assert.ok(typeof err.status === 'number' && err.status >= 400 && err.status < 500, `unexpected error: ${err.status} ${err.message}`); assert.match(String(err.message), reason); return }
      throw new Error(`was allowed, expected a refusal matching ${reason}`)
    }
    const c1 = await mkAdmin('compliance', 'rst-1'), c2 = await mkAdmin('compliance', 'rst-2'), sup = await mkAdmin('support', 'rst-sup')
    const holder = await mkUser('rst'), other = await mkUser('rst-other')
    const acc = await mkAccount(holder.id as number, 976), dest = await mkAccount(other.id as number, 977)
    await postDeposit(payload, undefined, { accountId: acc.id, amount: 50_000, method: 'cash', externalReference: `rst-seed-${run}` })
    await postDeposit(payload, undefined, { accountId: dest.id, amount: 1_000, method: 'cash', externalReference: `rst-seed2-${run}` })
    const out = (key: string, amount = 1_000) => postTransfer(payload, { fromAccountNumber: acc.accountNumber!, toAccountNumber: dest.accountNumber!, amount, narrative: 'r', idempotencyKey: `${key}-${run}`, ownerId: holder.id as number })
    // Support staff cannot place a restriction; reasons are required.
    await denied(payload.create({ collection: 'account-restrictions', overrideAccess: false, user: asStaff(sup), data: { account: acc.id, kind: 'no-debits', reason: 'Court order 123 of 2026' } as never }))
    await refusedWith(payload.create({ collection: 'account-restrictions', overrideAccess: false, user: asStaff(c1), data: { account: acc.id, kind: 'no-debits', reason: 'short' } as never }), /reason/)
    const r = await payload.create({ collection: 'account-restrictions', overrideAccess: false, user: asStaff(c1), data: { account: acc.id, kind: 'no-debits', reason: 'Preservation order pending', legalReference: 'HC 2026/1234', status: 'active' } as never })
    assert.equal(r.status, 'proposed', 'a new restriction must wait for a second approval')
    await out('rst-before')  // proposed only: not in force
    await refusedWith(payload.update({ collection: 'account-restrictions', id: r.id, overrideAccess: false, user: asStaff(c1), data: { status: 'active' } as never }), /different staff member/)
    const active = await payload.update({ collection: 'account-restrictions', id: r.id, overrideAccess: false, user: asStaff(c2), data: { status: 'active', kind: 'no-credits', reason: 'changed' } as never })
    assert.equal(active.status, 'active'); assert.equal(active.kind, 'no-debits', 'kind cannot change'); assert.equal(active.reason, 'Preservation order pending', 'reason cannot change')
    // In force: nothing leaves, money still arrives, a staff correction still posts, a fee does not.
    const before = await balance(acc.id as number)
    await refusedWith(out('rst-during'), /restricted/)
    await refusedWith(createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: acc.id, amount: 1_000, reference: `WD-RST-${run}`.slice(0, 40), data: { owner: holder.id, payoutMethod: 'bank-account', payoutDetails: 'x' } }), /restricted/)
    await refusedWith(adj(payload, undefined, { accountId: acc.id, kind: 'fee', direction: 'debit', amount: 100, reason: 'Monthly fee' }), /restricted/)
    assert.equal(await balance(acc.id as number), before, 'nothing left a restricted account')
    await postDeposit(payload, undefined, { accountId: acc.id, amount: 2_000, method: 'cash', externalReference: `rst-in-${run}` })
    await adj(payload, undefined, { accountId: acc.id, kind: 'adjustment', direction: 'debit', amount: 500, reason: 'Correct a duplicated deposit' })
    assert.equal(await balance(acc.id as number), before + 2_000 - 500)
    // Lifting needs two people too; until then the hold stays in force.
    await denied(payload.delete({ collection: 'account-restrictions', id: r.id, overrideAccess: false, user: asStaff(c2) }))
    await refusedWith(payload.update({ collection: 'account-restrictions', id: r.id, overrideAccess: false, user: asStaff(c2), data: { status: 'lifted' } as never }), /not allowed/)
    await payload.update({ collection: 'account-restrictions', id: r.id, overrideAccess: false, user: asStaff(c2), data: { status: 'lift-proposed', liftReason: 'Order discharged by the court' } as never })
    await refusedWith(out('rst-lifting'), /restricted/)
    await refusedWith(payload.update({ collection: 'account-restrictions', id: r.id, overrideAccess: false, user: asStaff(c2), data: { status: 'lifted' } as never }), /different staff member/)
    const lifted = await payload.update({ collection: 'account-restrictions', id: r.id, overrideAccess: false, user: asStaff(c1), data: { status: 'lifted' } as never })
    assert.equal(lifted.status, 'lifted'); assert.ok(lifted.liftedBy && lifted.approvedBy && lifted.requestedBy)
    await out('rst-after')
    // A no-credits hold sends incoming kwacha from the gateway to suspense, not to the account.
    const nc = await payload.create({ collection: 'account-restrictions', overrideAccess: false, user: asStaff(c2), data: { account: acc.id, kind: 'no-credits', reason: 'Account under investigation' } as never })
    await payload.update({ collection: 'account-restrictions', id: nc.id, overrideAccess: false, user: asStaff(c1), data: { status: 'active' } as never })
    const held = await balance(acc.id as number)
    const g1 = await gw.receiveCredit(payload, { rail: 'eft', providerReference: `RST-GW-${run}`, accountNumber: acc.accountNumber!, amount: 3_000, currency: 'ZMW', adapter: 'test' })
    assert.equal(g1.status, 'unmatched'); assert.equal(await balance(acc.id as number), held)
    await refusedWith(postDeposit(payload, undefined, { accountId: acc.id, amount: 1_000, method: 'cash', externalReference: `rst-in2-${run}` }), /cannot receive/)
    await out('rst-nc-out')  // money may still leave under a no-credits hold
    // Gateway rails carry kwacha: a credit to a rand account goes to suspense, never 1:1 into rand.
    const saved = process.env.ACCOUNT_CURRENCIES_ZM
    process.env.ACCOUNT_CURRENCIES_ZM = 'ZMW,ZAR'
    try {
      const zar = await payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mkAccountNumber(978), owner: other.id, status: 'approved', type: 'Everyday', currency: 'ZAR' } as never })
      const g2 = await gw.receiveCredit(payload, { rail: 'eft', providerReference: `RST-ZAR-${run}`, accountNumber: zar.accountNumber!, amount: 3_000, currency: 'ZMW', adapter: 'test' })
      assert.equal(g2.status, 'unmatched'); assert.equal(await balance(zar.id as number), 0)
    } finally { if (saved === undefined) delete process.env.ACCOUNT_CURRENCIES_ZM; else process.env.ACCOUNT_CURRENCIES_ZM = saved }
    const rec = await reconcile(payload)
    const failed = rec.checks.filter(c => !c.ok && !/cut-over/.test(c.name)).map(c => c.name)
    assert.deepEqual(failed, [])
  })
  await check('Financial statements: each currency\'s balance sheet balances, and the period figures match the trial balance', async () => {
    const { financialStatements } = await import('../../src/lib/financial-statements')
    const end = new Date(Date.now() + 60_000).toISOString()
    for (const c of ['ZMW', 'ZAR'] as const) {
      const s = await financialStatements(payload, c, '1970-01-01T00:00:00.000Z', end)
      assert.equal(s.balanced, true, `${c} balance sheet`)
      const tb = await trialBalance(payload, undefined, c)
      const tbOf = (type: string) => tb.rows.filter(r => r.type === type).reduce((n, r) => n + r.balance, 0)
      assert.equal(s.totalAssets, tbOf('asset')); assert.equal(s.totalLiabilities, tbOf('liability'))
      assert.equal(s.netIncome, tbOf('income') - tbOf('expense'))
    }
  })
  await check('Onboarding per country: SA ID checked, risk rated at submission, high risk needs enhanced due diligence by a different person, sanctions match stops approval, South Africans get a rand account', async () => {
    const asStaff = (a: { id: number | string }) => ({ ...a, collection: 'admins' }) as never
    const refusedWith = async (p: Promise<unknown>, reason: RegExp) => {
      try { await p } catch (e) { const err = e as { status?: number; message?: string }; assert.ok(typeof err.status === 'number' && err.status >= 400 && err.status < 500, `unexpected error: ${err.status} ${err.message}`); assert.match(String(err.message), reason); return }
      throw new Error(`was allowed, expected a refusal matching ${reason}`)
    }
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
    const upload = (u: { id: number | string }, application: number | string, kind: string) => payload.create({ collection: 'application-documents', overrideAccess: false, user: { ...u, collection: 'users' } as never, context: { documentUpload: true }, data: { application, kind } as never, file: { data: png, mimetype: 'image/png', name: `${kind}.png`, size: png.length } })
    const apply = async (u: { id: number | string }, data: Record<string, unknown>) => payload.create({ collection: 'applications', overrideAccess: false, user: { ...u, collection: 'users' } as never, context: { applicationMutation: true }, data: data as never })
    const save = (u: { id: number | string }, id: number | string, data: Record<string, unknown>, submit = false) => payload.update({ collection: 'applications', id, overrideAccess: false, user: { ...u, collection: 'users' } as never, context: { applicationMutation: true, submitApplication: submit }, data: data as never })
    const za = { jurisdiction: 'ZA', accountType: 'Everyday', fullName: 'Thandi Nomvula Dube', phone: '+27821234567', birthDate: '1980-01-01', nationality: 'South African', idType: 'SA ID', idNumber: '8001015009087', address: '12 Long Street', city: 'Johannesburg', province: 'Gauteng', employment: 'Employed', sourceOfFunds: 'Salary', monthlyIncome: 30_000, politicallyExposed: true, sourceOfWealth: 'Salary as a provincial official and an inherited family home.', termsAccepted: true, privacyAccepted: true }
    const ops = await mkAdmin('operations', 'kyc-ops'), c1 = await mkAdmin('compliance', 'kyc-c1')
    const applicant = await mkUser('kyc-za')
    await payload.update({ collection: 'users', id: applicant.id, overrideAccess: true, data: { name: za.fullName, emailVerifiedAt: new Date().toISOString(), phoneVerifiedAt: new Date().toISOString(), verifiedPhone: za.phone } as never })
    // Country rules: a Zambian NRC or phone is refused for South Africa; a wrong SA ID check digit is refused.
    await refusedWith(apply(applicant, { ...za, idNumber: '8001015009088' }), /does not look right/)
    await refusedWith(apply(applicant, { ...za, idType: 'NRC', idNumber: '123456/78/9' }), /SA ID or Passport/)
    await refusedWith(apply(applicant, { ...za, phone: '+260971234567' }), /\+27/)
    const app = await apply(applicant, za)
    for (const kind of ['identity', 'address', 'selfie']) await upload(applicant, app.id, kind)
    // The applicant cannot rate themselves low.
    const submitted = await save(applicant, app.id, { riskRating: 'low', eddStatus: 'approved', riskScore: 0 }, true)
    assert.equal(submitted.status, 'submitted'); assert.equal(submitted.riskRating, 'high'); assert.equal(submitted.eddStatus, 'required')
    assert.ok(submitted.riskScore! >= 5); assert.match(String(submitted.riskFactors), /Politically exposed/)
    const user = await payload.findByID({ collection: 'users', id: applicant.id, overrideAccess: true, depth: 0 })
    assert.equal(user.jurisdiction, 'ZA')
    const account = (await payload.find({ collection: 'accounts', overrideAccess: true, depth: 0, where: { application: { equals: app.id } } })).docs[0]
    assert.equal(account.currency, 'ZAR', 'a South African applicant\'s first account is in rand')
    // High risk: no approval until compliance completes enhanced due diligence; only compliance records it.
    await refusedWith(payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(ops), data: { status: 'approved' } as never }), /enhanced due diligence/)
    await refusedWith(payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(ops), data: { eddStatus: 'approved', eddNote: 'Checked everything thoroughly here.' } as never }), /Only compliance/)
    await refusedWith(payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(c1), data: { eddStatus: 'approved', eddNote: 'ok' } as never }), /at least 20/)
    const edd = await payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(c1), data: { eddStatus: 'approved', eddNote: 'Source of wealth verified against payslips and deed; no adverse media; senior manager signed off.', eddBy: ops.id } as never })
    assert.equal(edd.eddStatus, 'approved'); assert.equal(String(typeof edd.eddBy === 'object' ? edd.eddBy?.id : edd.eddBy), String(c1.id), 'the sign-off records who did it, not what was sent')
    await refusedWith(payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(c1), data: { eddStatus: 'declined', eddNote: 'Changing my mind after the fact here.' } as never }), /recorded once/)
    // Documents must be checked by staff, and the proof of address must be current.
    const docsOf = async (applicationId: number | string) => (await payload.find({ collection: 'application-documents', overrideAccess: true, depth: 0, where: { application: { equals: applicationId } } })).docs
    const verify = (id: number | string, data: Record<string, unknown>, by = ops) => payload.update({ collection: 'application-documents', id, overrideAccess: false, user: asStaff(by), data: data as never })
    await refusedWith(payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(ops), data: { status: 'approved' } as never }), /check and accept identity document, proof of address/)
    const zaDocs = await docsOf(app.id)
    await denied(payload.update({ collection: 'application-documents', id: zaDocs[0].id, overrideAccess: false, user: { ...applicant, collection: 'users' } as never, data: { verificationStatus: 'accepted' } as never }))
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10), recent = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10)
    for (const d of zaDocs) {
      if (d.kind === 'address') await refusedWith(verify(d.id, { verificationStatus: 'accepted' }), /date on the proof of address/)
      const doneDoc = await verify(d.id, { verificationStatus: 'accepted', documentDate: d.kind === 'address' ? old : undefined, kind: 'supporting', owner: ops.id })
      assert.equal(doneDoc.kind, d.kind, 'the document kind cannot change'); assert.equal(String(typeof doneDoc.verifiedBy === 'object' ? doneDoc.verifiedBy?.id : doneDoc.verifiedBy), String(ops.id))
    }
    await refusedWith(payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(ops), data: { status: 'approved' } as never }), /older than 92 days/)
    await verify(zaDocs.find(d => d.kind === 'address')!.id, { verificationStatus: 'accepted', documentDate: recent })
    const approved = await payload.update({ collection: 'applications', id: app.id, overrideAccess: false, user: asStaff(ops), data: { status: 'approved' } as never })
    assert.equal(approved.status, 'approved')
    const customer = await payload.findByID({ collection: 'users', id: applicant.id, overrideAccess: true, depth: 0 })
    assert.equal(customer.riskRating, 'high'); assert.equal(String(customer.kycReviewDue).slice(0, 4), String(new Date().getUTCFullYear() + 1), 'high risk: first review in a year')
    // Periodic review: compliance only, notes required, rating change sets the next due date; reviews never change.
    await denied(payload.create({ collection: 'kyc-reviews', overrideAccess: false, user: asStaff(ops), data: { customer: applicant.id, outcome: 'no-change', notes: 'All documents still valid and activity matches the profile.' } as never }))
    await refusedWith(payload.create({ collection: 'kyc-reviews', overrideAccess: false, user: asStaff(c1), data: { customer: applicant.id, outcome: 'no-change', notes: 'fine' } as never }), /at least 20/)
    await refusedWith(payload.create({ collection: 'kyc-reviews', overrideAccess: false, user: asStaff(c1), data: { customer: applicant.id, outcome: 'rating-changed', newRating: 'high', notes: 'Activity reviewed against the declared profile.' } as never }), /new risk rating/)
    const review = await payload.create({ collection: 'kyc-reviews', overrideAccess: false, user: asStaff(c1), data: { customer: applicant.id, outcome: 'rating-changed', newRating: 'medium', notes: 'No longer in public office for over 12 months; activity matches the salary declared.', reviewedBy: ops.id } as never })
    assert.equal(review.previousRating, 'high'); assert.equal(String(typeof review.reviewedBy === 'object' ? review.reviewedBy?.id : review.reviewedBy), String(c1.id))
    const reviewed = await payload.findByID({ collection: 'users', id: applicant.id, overrideAccess: true, depth: 0 })
    assert.equal(reviewed.riskRating, 'medium'); assert.equal(String(reviewed.kycReviewDue).slice(0, 4), String(new Date().getUTCFullYear() + 2), 'medium risk: next review in two years')
    await denied(payload.update({ collection: 'kyc-reviews', id: review.id, overrideAccess: false, user: asStaff(c1), data: { notes: 'Rewritten after the fact to hide something.' } as never }))
    await denied(payload.delete({ collection: 'kyc-reviews', id: review.id, overrideAccess: false, user: asStaff(c1) }))

    // A business application needs the company documents; a sanctions match stops approval.
    const biz = await mkUser('kyc-biz')
    await payload.update({ collection: 'users', id: biz.id, overrideAccess: true, data: { name: 'Mwila Banda Chisenga', emailVerifiedAt: new Date().toISOString(), phoneVerifiedAt: new Date().toISOString(), verifiedPhone: '+260971234500' } as never })
    const owners = [{ fullName: 'Mwila Banda Chisenga', nationality: 'Zambian', idType: 'NRC', idNumber: '123456/78/1', ownershipPercent: 60, control: 'shareholder', politicallyExposed: false }, { fullName: 'Grace Phiri Zulu', nationality: 'Zambian', idType: 'NRC', idNumber: '654321/87/2', ownershipPercent: 40, control: 'shareholder', politicallyExposed: false }]
    const zm = { beneficialOwners: owners, accountType: 'Business', fullName: 'Mwila Banda Chisenga', phone: '+260971234500', birthDate: '1985-05-05', nationality: 'Zambian', idType: 'NRC', idNumber: '123456/78/1', address: 'Plot 1, Cairo Road', city: 'Lusaka', province: 'Lusaka', employment: 'Self-employed', sourceOfFunds: 'Business income', monthlyIncome: 20_000, politicallyExposed: false, termsAccepted: true, privacyAccepted: true }
    await refusedWith(apply(biz, { ...zm, beneficialOwners: [owners[0], { ...owners[1], ownershipPercent: 60 }] }), /more than 100%/)
    await refusedWith(apply(biz, { ...zm, beneficialOwners: [{ ...owners[1], idNumber: '1234' }] }), /123456\/78\/9/)
    const bapp = await apply(biz, zm)
    for (const kind of ['identity', 'address', 'selfie']) await upload(biz, bapp.id, kind)
    await refusedWith(save(biz, bapp.id, {}, true), /company registration certificate, shareholding/)
    for (const kind of ['business-registration', 'ownership']) await upload(biz, bapp.id, kind)
    const bsub = await save(biz, bapp.id, {}, true)
    assert.equal(bsub.riskRating, 'low'); assert.equal(bsub.eddStatus, 'not-required')
    // A listed beneficial owner stops approval even when the applicant is clean.
    for (const d of await docsOf(bapp.id)) await verify(d.id, { verificationStatus: 'accepted', documentDate: d.kind === 'address' ? recent : undefined })
    await payload.create({ collection: 'sanctions-entries', overrideAccess: true, data: { name: 'Zulu Grace Phiri', listSource: `Test list B ${run}` } as never })
    await refusedWith(payload.update({ collection: 'applications', id: bapp.id, overrideAccess: false, user: asStaff(ops), data: { status: 'approved' } as never }), /beneficial owner Grace Phiri Zulu matches/)
    await payload.create({ collection: 'sanctions-entries', overrideAccess: true, data: { name: 'Chisenga Mwila Banda', listSource: `Test list ${run}` } as never })
    await refusedWith(payload.update({ collection: 'applications', id: bapp.id, overrideAccess: false, user: asStaff(ops), data: { status: 'approved' } as never }), /sanctions list/)
    assert.equal((await payload.findByID({ collection: 'users', id: biz.id, overrideAccess: true, depth: 0 })).jurisdiction, 'ZM')
  })
  await check('ATM notes K10 to K200: loaded by maker-checker, the customer\'s chosen mix is paid exactly, the cassettes and GL 1020 move together', async () => {
    const atmLib = await import('../../src/lib/atm')
    const t = await mkAtm(`N${run}`)
    await cashEvent(t.id, 'load', { notes10: 30, notes20: 20, notes50: 20, notes100: 10, notes200: 10 })
    const loaded = await kwachaIn(t.id)
    assert.equal(loaded[10], 30); assert.equal(loaded[200], 10)
    await payload.update({ collection: 'atms', id: t.id, overrideAccess: true, data: { status: 'online' } as never })
    const owner = await mkUser('atmnotes'), acc = await mkAccount(owner.id as number, 979)
    await postDeposit(payload, undefined, { accountId: acc.id, amount: 300_000, method: 'cash', externalReference: `ATMN-${run}` })
    // The customer chose 2 × K200 + 1 × K50 + 5 × K10 for K500 (not the fewest-notes mix).
    const available = loaded
    const chosen = { '200': 2, '50': 1, '10': 5 }
    assert.equal(atmLib.chosenNotesProblem(chosen, 500, available, 40), null)
    assert.match(String(atmLib.chosenNotesProblem({ '200': 11 }, 2200, available, 40)), /enough K200/)
    const glBefore = (await trialBalance(payload)).rows.find(r => r.code === '1020')!.balance
    await postWithdrawal(payload, undefined, { accountId: acc.id, amount: 50_000, reference: `ATMN-W-${run}`, payout: 'ATM test', cassette: { atmId: t.id, notes: { 200: 2, 50: 1, 10: 5 }, direction: 'remove', atMachine: true } })
    const after = await kwachaIn(t.id)
    assert.deepEqual([after[10], after[20], after[50], after[100], after[200]], [25, 20, 19, 10, 8])
    assert.equal((await trialBalance(payload)).rows.find(r => r.code === '1020')!.balance, glBefore - 50_000)
    // Notes the machine lacks are refused and nothing moves.
    const bal = await balance(acc.id as number)
    await denied(postWithdrawal(payload, undefined, { accountId: acc.id, amount: 180_000, reference: `ATMN-X-${run}`, payout: 'ATM test', cassette: { atmId: t.id, notes: { 200: 9 }, direction: 'remove', atMachine: true } }))
    assert.equal(await balance(acc.id as number), bal)
    // A deposit of K10 and K200 notes goes into the cassettes and 1020 together.
    await postDeposit(payload, undefined, { accountId: acc.id, amount: 41_000, method: 'atm', externalReference: `ATMN-D-${run}`, cassette: { atmId: t.id, notes: { 200: 2, 10: 1 }, direction: 'add' } })
    const dep = await kwachaIn(t.id)
    assert.equal(dep[200], 10); assert.equal(dep[10], 26)
    const failed = (await reconcile(payload)).checks.filter(c => !c.ok && !/cut-over/.test(c.name)).map(c => c.name)
    assert.deepEqual(failed, [])
  })
  await check('Multi-currency cassettes: loads, unloads and counts per cassette and currency, each currency on its own books; capacity, layout and fault rules; cash-not-paid returns K10 and K200 notes too', async () => {
    const recAll = async () => { const rec = await reconcile(payload); const bad = rec.checks.filter(c => !c.ok); assert.deepEqual(bad.map(c => `${c.name}: ${c.expected} vs ${c.actual}`), []) }
    const t = await payload.create({ collection: 'atms', overrideAccess: true, data: { terminalId: `MC${run}`, displayName: 'Multi-currency test', status: 'maintenance', location: { address: 'Airport', city: 'Lusaka' }, newTerminalKey: `mc${run}`.padEnd(40, 'x'),
      cassettes: [{ position: 'C1', currency: 'ZMW', denomination: 200, capacity: 100 }, { position: 'C2', currency: 'ZMW', denomination: 10, capacity: 100 }, { position: 'C3', currency: 'USD', denomination: 20, capacity: 50 }, { position: 'C4', currency: 'ZAR', denomination: 100, capacity: 50 }] } as never })
    const ev = (kind: string, lines: { position: string; notes: number }[]) => payload.create({ collection: 'atm-cash-events', ...asOps1(), data: { atm: t.id, kind, lines, reason: 'CIT slip MC-1' } as never })
    const approve = (id: number | string) => payload.update({ collection: 'atm-cash-events', id, ...asOps2(), data: { status: 'approved' } as never })
    const gl = async (code: string, c: 'ZMW' | 'USD' | 'ZAR') => (await trialBalance(payload, undefined, c)).rows.find(r => r.code === code)?.balance ?? 0
    const [z0, u0, r0] = [await gl('1020', 'ZMW'), await gl('1020', 'USD'), await gl('1020', 'ZAR')]
    // A wrong banknote for the currency is refused at set-up.
    await denied(payload.create({ collection: 'atms', overrideAccess: true, data: { terminalId: `MX${run}`, displayName: 'x', location: { address: 'a', city: 'b' }, newTerminalKey: 'z'.repeat(40), cassettes: [{ position: 'C1', currency: 'GBP', denomination: 100, capacity: 10 }] } as never }))
    // Unknown position, missing lines, over capacity: refused before anything moves.
    await denied(ev('load', [{ position: 'C9', notes: 1 }]))
    await denied(ev('load', []))
    const over = await ev('load', [{ position: 'C3', notes: 51 }])
    await denied(approve(over.id))
    // A load across three currencies: one journal per currency, vault to ATM cash, notes in the right cassettes.
    const load = await approve((await ev('load', [{ position: 'C1', notes: 20 }, { position: 'C2', notes: 50 }, { position: 'C3', notes: 40 }, { position: 'C4', notes: 10 }])).id) as { journalReference?: string }
    assert.equal(String(load.journalReference).split(', ').length, 3)
    assert.equal(await gl('1020', 'ZMW') - z0, 450_000); assert.equal(await gl('1020', 'USD') - u0, 80_000); assert.equal(await gl('1020', 'ZAR') - r0, 100_000)
    const rows = () => payload.findByID({ collection: 'atms', id: t.id, overrideAccess: true }).then(a => cassettesOf(a))
    assert.deepEqual((await rows()).map(c => c.notes), [20, 50, 40, 10])
    await recAll()
    // A count must list every cassette; a USD shortage goes to USD cash differences (1960), nothing else moves.
    await denied(ev('count', [{ position: 'C1', notes: 20 }]))
    const d0 = await gl('1960', 'USD')
    await approve((await ev('count', [{ position: 'C1', notes: 20 }, { position: 'C2', notes: 50 }, { position: 'C3', notes: 38 }, { position: 'C4', notes: 10 }])).id)
    assert.equal(await gl('1960', 'USD') - d0, 4_000); assert.equal(await gl('1020', 'USD') - u0, 76_000)
    await recAll()
    // Layout: a cassette holding notes cannot change currency or banknote, or be removed; changes need maintenance.
    const current = (await payload.findByID({ collection: 'atms', id: t.id, overrideAccess: true })).cassettes ?? []
    const without = (pos: string) => current.filter(c => c.position !== pos).map(c => ({ ...c, notes: undefined }))
    await denied(payload.update({ collection: 'atms', id: t.id, ...asOps1(), data: { cassettes: current.map(c => c.position === 'C3' ? { ...c, notes: undefined, currency: 'EUR', denomination: 20 } : { ...c, notes: undefined }) } as never }))
    await denied(payload.update({ collection: 'atms', id: t.id, ...asOps1(), data: { cassettes: without('C4') } as never }))
    await payload.update({ collection: 'atms', id: t.id, overrideAccess: true, data: { status: 'online' } as never })
    await denied(payload.update({ collection: 'atms', id: t.id, ...asOps1(), data: { cassettes: [...current.map(c => ({ ...c, notes: undefined })), { position: 'C5', currency: 'EUR', denomination: 50, capacity: 10 }] } as never }))
    // Marking a cassette faulty is allowed while in service, and payouts then skip it.
    await payload.update({ collection: 'atms', id: t.id, ...asOps1(), data: { cassettes: current.map(c => ({ ...c, notes: undefined, status: c.position === 'C1' ? 'fault' : c.status })) } as never })
    const owner = await mkUser('mc-cust'), acc = await mkAccount(owner.id as number, 987)
    await postDeposit(payload, undefined, { accountId: acc.id, amount: 500_000, method: 'cash', externalReference: `MC-${run}` })
    await denied(postWithdrawal(payload, undefined, { accountId: acc.id, amount: 20_000, reference: `MC-W0-${run}`, payout: 'ATM test', cassette: { atmId: t.id, notes: { 200: 1 }, direction: 'remove', atMachine: true } }))
    // Notes in another currency never move with a kwacha posting.
    await assert.rejects(postWithdrawal(payload, undefined, { accountId: acc.id, amount: 2_000, reference: `MC-W1-${run}`, payout: 'ATM test', cassette: { atmId: t.id, notes: { 20: 1 }, direction: 'remove', atMachine: true, currency: 'USD' } }))
    // Cash not paid on a payout with K10 notes (and K200 from a cassette back in service): every note goes back.
    await payload.update({ collection: 'atms', id: t.id, ...asOps1(), data: { cassettes: current.map(c => ({ ...c, notes: undefined, status: 'in-service' })) } as never })
    const w = await postWithdrawal(payload, undefined, { accountId: acc.id, amount: 21_000, reference: `MC-W2-${run}`, payout: 'ATM test', cassette: { atmId: t.id, notes: { 200: 1, 10: 1 }, direction: 'remove', atMachine: true } })
    const tx = await payload.create({ collection: 'atm-transactions', overrideAccess: true, data: { reference: `MC-W2-${run}`, terminal: t.id, type: 'withdrawal', status: 'unconfirmed', account: acc.id, owner: owner.id, amount: 21_000, notes: { '200': 1, '10': 1 }, ledgerReference: w.reference } as never })
    const bal = await balance(acc.id as number)
    await payload.update({ collection: 'atm-transactions', id: tx.id, ...asOps1(), data: { resolution: 'cash-not-paid', resolutionNote: 'Camera shows no cash taken; count agrees' } as never })
    assert.equal(await balance(acc.id as number), bal + 21_000)
    assert.deepEqual((await rows()).map(c => c.notes), [20, 50, 38, 10])
    await recAll()
  })
  await check('ATM cash currencies: foreign banknote books hold only cash and the FX position; foreign cash is off until an approved permission; quotes use only approved, fresh rates and fees', async () => {
    const atmFx = await import('../../src/lib/atm-fx')
    const st = (u: { id: number }) => ({ ...u, collection: 'admins' }) as never
    const [t1, t2, c1, c2] = [await mkAdmin('treasury', 'afx-t1'), await mkAdmin('treasury', 'afx-t2'), await mkAdmin('compliance', 'afx-c1'), await mkAdmin('compliance', 'afx-c2')]
    // A US dollar journal may use only the vault, ATM banknote, cash-difference, FX-position and suspense accounts
    // (ATM banknotes only together with notes in a cassette: see the cassette check).
    await inLedgerTransaction(payload, undefined, req => writeJournal(payload, req, { reference: `USD-OK-${run}`, groupId: `usd-${run}`, source: 'test', narrative: 'usd position', currency: 'USD', lines: [{ code: '1010', side: 'debit', amount: 100 }, { code: '1970', side: 'credit', amount: 100 }] }))
    await assert.rejects(inLedgerTransaction(payload, undefined, req => writeJournal(payload, req, { reference: `USD-BAD-${run}`, groupId: `usd-${run}`, source: 'test', narrative: 'usd deposit', currency: 'USD', lines: [{ code: '2010', side: 'credit', amount: 100 }, { code: '1970', side: 'debit', amount: 100 }] })))
    const rec = await reconcile(payload)
    const usdCheck = rec.checks.find(c => c.name.startsWith('USD trial balance'))
    assert.ok(usdCheck?.ok, 'USD book balanced and reconciled on its own')
    const usdTb = await trialBalance(payload, undefined, 'USD')
    assert.ok(usdTb.rows.every(r => ['1010', '1020', '1900', '1960', '1970'].includes(r.code)))
    // Rates: to banknote currencies only from an account currency; maker-checker as for transfers.
    await denied(payload.create({ collection: 'fx-rates', ...as(st(t1)), data: { from: 'USD', to: 'ZMW', rate: '27.4', feeBps: 0, feeMinimumMajor: 0, source: 'Dealer' } as never }))
    const rate = await payload.create({ collection: 'fx-rates', ...as(st(t1)), data: { from: 'ZMW', to: 'USD', rate: '0.0365', feeBps: 150, feeMinimumMajor: 10, source: `Dealer ${run}` } as never })
    // Foreign cash is off: no permission yet, even with a rate in force.
    await payload.update({ collection: 'fx-rates', id: rate.id, ...as(st(t2)), data: { status: 'approved' } as never })
    await assert.rejects(atmFx.quoteAtmCash(payload, undefined, { country: 'ZM', accountCurrency: 'ZMW', cashCurrency: 'USD', cashAmount: 10_000 }), /not available at ATMs in Zambia/)
    assert.deepEqual(await atmFx.allowedCashCurrencies(payload, undefined, 'ZM'), ['ZMW'])
    // Permissions: never for the home currency, approval reference required, a second compliance officer approves.
    await denied(payload.create({ collection: 'cash-currency-permissions', ...as(st(c1)), data: { country: 'ZM', currency: 'ZMW', action: 'enable', authorisationReference: 'BoZ/1/2026' } as never }))
    await denied(payload.create({ collection: 'cash-currency-permissions', ...as(st(c1)), data: { country: 'ZM', currency: 'USD', action: 'enable' } as never }))
    await denied(payload.create({ collection: 'cash-currency-permissions', ...as(st(t1)), data: { country: 'ZM', currency: 'USD', action: 'enable', authorisationReference: 'BoZ/1/2026' } as never }))
    const perm = await payload.create({ collection: 'cash-currency-permissions', ...as(st(c1)), data: { country: 'ZM', currency: 'USD', action: 'enable', authorisationReference: `BoZ/AD/${run}` } as never })
    await denied(payload.update({ collection: 'cash-currency-permissions', id: perm.id, ...as(st(c1)), data: { status: 'approved' } as never }))
    await assert.rejects(atmFx.quoteAtmCash(payload, undefined, { country: 'ZM', accountCurrency: 'ZMW', cashCurrency: 'USD', cashAmount: 10_000 }), /not available/)
    await payload.update({ collection: 'cash-currency-permissions', id: perm.id, ...as(st(c2)), data: { status: 'approved' } as never })
    await denied(payload.update({ collection: 'cash-currency-permissions', id: perm.id, ...as(st(c2)), data: { country: 'ZA' } as never }))
    // On in Zambia only.
    await assert.rejects(atmFx.quoteAtmCash(payload, undefined, { country: 'ZA', accountCurrency: 'ZMW', cashCurrency: 'USD', cashAmount: 10_000 }), /South Africa/)
    // Fee: maker-checker by treasury; applied only once approved.
    const fee = await payload.create({ collection: 'atm-fees', ...as(st(t1)), data: { country: 'ZM', cashCurrency: 'USD', accountCurrency: 'ZMW', fixedMajor: 15, bps: 0 } as never })
    let q = await atmFx.quoteAtmCash(payload, undefined, { country: 'ZM', accountCurrency: 'ZMW', cashCurrency: 'USD', cashAmount: 10_000 })
    assert.equal(q.atmFee, 0, 'a proposed fee is not charged')
    await denied(payload.update({ collection: 'atm-fees', id: fee.id, ...as(st(t1)), data: { status: 'approved' } as never }))
    await payload.update({ collection: 'atm-fees', id: fee.id, ...as(st(t2)), data: { status: 'approved' } as never })
    q = await atmFx.quoteAtmCash(payload, undefined, { country: 'ZM', accountCurrency: 'ZMW', cashCurrency: 'USD', cashAmount: 10_000 })
    assert.deepEqual({ cost: q.cost, fxFee: q.fxFee, atmFee: q.atmFee, debit: q.debitAmount, inverse: q.inverseRate, converted: q.converted }, { cost: 273_973, fxFee: 4_110, atmFee: 1_500, debit: 279_583, inverse: '27.39726027', converted: true })
    assert.equal(q.rateReference, (rate as { reference?: string }).reference)
    // Home currency: no rate, no permission needed; a K50 fee set for kwacha.
    const kFee = await payload.create({ collection: 'atm-fees', ...as(st(t1)), data: { country: 'ZM', cashCurrency: 'ZMW', accountCurrency: 'ZMW', fixedMajor: 5, bps: 50 } as never })
    await payload.update({ collection: 'atm-fees', id: kFee.id, ...as(st(t2)), data: { status: 'approved' } as never })
    const home = await atmFx.quoteAtmCash(payload, undefined, { country: 'ZM', accountCurrency: 'ZMW', cashCurrency: 'ZMW', cashAmount: 100_000 })
    assert.deepEqual([home.cost, home.fxFee, home.atmFee, home.debitAmount, home.converted], [100_000, 0, 1_000, 101_000, false])
    // A stale rate is never used: age the approval past FX_RATE_MAX_AGE_HOURS.
    await payload.db.updateOne({ collection: 'fx-rates', id: rate.id, data: { decidedAt: new Date(Date.now() - 25 * 3_600_000).toISOString() } } as never)
    await assert.rejects(atmFx.quoteAtmCash(payload, undefined, { country: 'ZM', accountCurrency: 'ZMW', cashCurrency: 'USD', cashAmount: 10_000 }), /not available right now/)
    // Switching off (approved) stops it again; the newest decision is the one in force.
    const off = await payload.create({ collection: 'cash-currency-permissions', ...as(st(c2)), data: { country: 'ZM', currency: 'USD', action: 'disable' } as never })
    await payload.update({ collection: 'cash-currency-permissions', id: off.id, ...as(st(c1)), data: { status: 'approved' } as never })
    assert.equal(await atmFx.cashCurrencyAllowed(payload, undefined, 'ZM', 'USD'), false)
    // Nothing deletes these records.
    await denied(payload.delete({ collection: 'cash-currency-permissions', id: perm.id, ...as(st(c1)) }))
    await denied(payload.delete({ collection: 'atm-fees', id: fee.id, ...as(st(t1)) }))
  })
  await check('ATM withdrawals from a quote: rate and fees shown and locked, quote used once and only before it expires, account and machine bound; converted cash books both currencies; cash not paid returns money, fees and notes once', async () => {
    const atmFx = await import('../../src/lib/atm-fx')
    const st = (u: { id: number }) => ({ ...u, collection: 'admins' }) as never
    const recAll = async () => { const rec = await reconcile(payload); assert.deepEqual(rec.checks.filter(c => !c.ok).map(c => `${c.name}: ${c.expected} vs ${c.actual}`), []) }
    const gl = async (code: string, c: 'ZMW' | 'USD') => (await trialBalance(payload, undefined, c)).rows.find(r => r.code === code)?.balance ?? 0
    const [t1, t2, c1, c2] = [await mkAdmin('treasury', 'aqw-t1'), await mkAdmin('treasury', 'aqw-t2'), await mkAdmin('compliance', 'aqw-c1'), await mkAdmin('compliance', 'aqw-c2')]
    // US dollar cash on again in Zambia, with a fresh rate (the previous check left it off and the rate stale).
    const perm = await payload.create({ collection: 'cash-currency-permissions', ...as(st(c1)), data: { country: 'ZM', currency: 'USD', action: 'enable', authorisationReference: `BoZ/AD2/${run}` } as never })
    await payload.update({ collection: 'cash-currency-permissions', id: perm.id, ...as(st(c2)), data: { status: 'approved' } as never })
    const rate = await payload.create({ collection: 'fx-rates', ...as(st(t1)), data: { from: 'ZMW', to: 'USD', rate: '0.0365', feeBps: 150, feeMinimumMajor: 10, source: `Dealer 2 ${run}` } as never })
    await payload.update({ collection: 'fx-rates', id: rate.id, ...as(st(t2)), data: { status: 'approved' } as never })
    const t = await payload.create({ collection: 'atms', overrideAccess: true, data: { terminalId: `QW${run}`, displayName: 'Quote test', status: 'maintenance', location: { address: 'Airport', city: 'Lusaka' }, newTerminalKey: `qw${run}`.padEnd(40, 'x'),
      cassettes: [{ position: 'C1', currency: 'ZMW', denomination: 100, capacity: 500 }, { position: 'C2', currency: 'USD', denomination: 20, capacity: 500 }] } as never })
    const ev = await payload.create({ collection: 'atm-cash-events', ...asOps1(), data: { atm: t.id, kind: 'load', lines: [{ position: 'C1', notes: 100 }, { position: 'C2', notes: 100 }], reason: 'CIT slip QW-1' } as never })
    await payload.update({ collection: 'atm-cash-events', id: ev.id, ...asOps2(), data: { status: 'approved' } as never })
    await payload.update({ collection: 'atms', id: t.id, overrideAccess: true, data: { status: 'online' } as never })
    const owner = await mkUser('aqw'), acc = await mkAccount(owner.id as number, 991), other = await mkAccount((await mkUser('aqw2')).id as number, 992)
    await postDeposit(payload, undefined, { accountId: acc.id, amount: 1_000_000, method: 'cash', externalReference: `QW-${run}` })
    await postDeposit(payload, undefined, { accountId: other.id, amount: 1_000_000, method: 'cash', externalReference: `QW2-${run}` })
    const rows = () => payload.findByID({ collection: 'atms', id: t.id, overrideAccess: true }).then(a => cassettesOf(a).map(c => c.notes))
    let n = 0
    const mkQuote = async (cashCurrency: 'ZMW' | 'USD', notes: Record<string, number>, over: Record<string, unknown> = {}) => {
      const cashAmount = Object.entries(notes).reduce((s, [d, c]) => s + Number(d) * c, 0) * 100
      const q = await atmFx.quoteAtmCash(payload, undefined, { country: 'ZM', accountCurrency: 'ZMW', cashCurrency, cashAmount })
      const reference = `QATM${run}Q${++n}`
      await payload.create({ collection: 'atm-quotes', overrideAccess: true, data: { reference, terminal: t.id, account: acc.id, owner: owner.id, country: 'ZM', cashCurrency, accountCurrency: 'ZMW', cashAmount, notes, rate: q.rate, inverseRate: q.inverseRate, cost: q.cost, fxFee: q.fxFee, atmFee: q.atmFee, debitAmount: q.debitAmount, converted: q.converted, rateReference: q.rateReference, feeReference: q.feeReference, expiresAt: new Date(Date.now() + 60_000).toISOString(), status: 'open', ...over } as never })
      return { reference, q }
    }
    const record = (ref: string) => (posted: { reference: string }, q: { debitAmount: number; reference: string; notes: unknown; cashCurrency: string; cashAmount: number }, req: unknown) => payload.create({ collection: 'atm-transactions', req: req as never, overrideAccess: true, data: { reference: ref, terminal: t.id, type: 'withdrawal', status: 'authorized', account: acc.id, owner: owner.id, amount: q.debitAmount, notes: q.notes, cashCurrency: q.cashCurrency, cashAmount: q.cashAmount, quote: q.reference, ledgerReference: posted.reference } as never })
    const pay = (quoteReference: string, ref: string, accountId: unknown = acc.id, atmId: unknown = t.id) => postAtmCashWithdrawal(payload, { quoteReference, accountId: accountId as number, atmId: atmId as number, reference: ref, ownerId: owner.id as number, record: record(ref) })
    const statusOf = async (reference: string) => (await payload.find({ collection: 'atm-quotes', overrideAccess: true, limit: 1, where: { reference: { equals: reference } } })).docs[0]?.status
    // Converted: US$100 in 5 × $20 from a kwacha account. Debit = cost + FX fee + ATM fee (the approved K15 USD fee).
    const [z1020, u1020, z1970, u1970, z4300, z4100] = [await gl('1020', 'ZMW'), await gl('1020', 'USD'), await gl('1970', 'ZMW'), await gl('1970', 'USD'), await gl('4300', 'ZMW'), await gl('4100', 'ZMW')]
    const usd = await mkQuote('USD', { 20: 5 })
    assert.deepEqual([usd.q.cost, usd.q.fxFee, usd.q.atmFee, usd.q.debitAmount], [273_973, 4_110, 1_500, 279_583])
    // Bound to its account and machine.
    await denied(pay(usd.reference, `QW-X1-${run}`, other.id))
    await denied(pay(usd.reference, `QW-X2-${run}`, acc.id, cashAtm.id))
    assert.equal(await statusOf(usd.reference), 'open')
    const bal0 = await balance(acc.id as number)
    await pay(usd.reference, `QW-U1-${run}`)
    assert.equal(await balance(acc.id as number), bal0 - 279_583)
    assert.deepEqual(await rows(), [100, 95])
    assert.equal(await gl('1020', 'USD') - u1020, -10_000); assert.equal(await gl('1970', 'USD') - u1970, 10_000)
    assert.equal(await gl('1970', 'ZMW') - z1970, -273_973); assert.equal(await gl('4300', 'ZMW') - z4300, 4_110); assert.equal(await gl('4100', 'ZMW') - z4100, 1_500)
    assert.equal(await gl('1020', 'ZMW'), z1020, 'no kwacha notes moved')
    assert.equal(await statusOf(usd.reference), 'used')
    await recAll()
    // Used once: a second use is refused, nothing moves.
    await denied(pay(usd.reference, `QW-U2-${run}`))
    assert.equal(await balance(acc.id as number), bal0 - 279_583)
    // The machine reports no cash paid: cost and both fees back, the dollars back in their cassette, both books unwound; once.
    const tx = (await payload.find({ collection: 'atm-transactions', overrideAccess: true, limit: 1, where: { reference: { equals: `QW-U1-${run}` } } })).docs[0]
    await reverseAtmCashWithdrawal(payload, undefined, { transactionId: tx.id, reason: 'test: no cash paid' })
    assert.equal(await balance(acc.id as number), bal0)
    assert.deepEqual(await rows(), [100, 100])
    assert.deepEqual([await gl('1020', 'USD'), await gl('1970', 'USD'), await gl('1970', 'ZMW'), await gl('4300', 'ZMW'), await gl('4100', 'ZMW')], [u1020, u1970, z1970, z4300, z4100])
    await denied(reverseAtmCashWithdrawal(payload, undefined, { transactionId: tx.id, reason: 'again' }))
    assert.equal(await balance(acc.id as number), bal0)
    await recAll()
    // Expired: refused, nothing moves.
    const old = await mkQuote('USD', { 20: 1 }, { expiresAt: new Date(Date.now() - 1_000).toISOString() })
    await denied(pay(old.reference, `QW-E1-${run}`))
    assert.equal(await balance(acc.id as number), bal0)
    // Machine out of service: refused inside the posting, and the quote stays open (the whole transaction rolled back).
    const svc = await mkQuote('USD', { 20: 1 })
    await payload.update({ collection: 'atms', id: t.id, overrideAccess: true, data: { status: 'maintenance' } as never })
    await assert.rejects(pay(svc.reference, `QW-M1-${run}`), /out of service/)
    assert.equal(await statusOf(svc.reference), 'open')
    assert.equal(await balance(acc.id as number), bal0)
    await payload.update({ collection: 'atms', id: t.id, overrideAccess: true, data: { status: 'online' } as never })
    // Same currency with the approved kwacha fee (K5 + 0.5%): K300 in 3 × K100, debit K306.50; ATM cash moves by K300 exactly.
    const kw = await mkQuote('ZMW', { 100: 3 })
    assert.deepEqual([kw.q.cost, kw.q.fxFee, kw.q.atmFee, kw.q.debitAmount, kw.q.converted], [30_000, 0, 650, 30_650, false])
    const k4100 = await gl('4100', 'ZMW'), k1020 = await gl('1020', 'ZMW')
    await pay(kw.reference, `QW-K1-${run}`)
    assert.equal(await balance(acc.id as number), bal0 - 30_650)
    assert.equal(await gl('1020', 'ZMW') - k1020, -30_000); assert.equal(await gl('4100', 'ZMW') - k4100, 650)
    assert.deepEqual(await rows(), [97, 100])
    await recAll()
    // Staff resolve the unconfirmed payout as not paid: everything back, notes back, once.
    const ktx = (await payload.find({ collection: 'atm-transactions', overrideAccess: true, limit: 1, where: { reference: { equals: `QW-K1-${run}` } } })).docs[0]
    await payload.update({ collection: 'atm-transactions', id: ktx.id, overrideAccess: true, context: { atmSettlement: true }, data: { status: 'unconfirmed' } as never })
    await payload.update({ collection: 'atm-transactions', id: ktx.id, ...asOps1(), data: { resolution: 'cash-not-paid', resolutionNote: 'Count agrees: no cash taken from C1' } as never })
    assert.equal(await balance(acc.id as number), bal0)
    assert.deepEqual(await rows(), [100, 100])
    assert.equal(await gl('4100', 'ZMW'), k4100)
    assert.equal((await payload.findByID({ collection: 'atm-transactions', id: ktx.id, overrideAccess: true })).status, 'reversed')
    await recAll()
    // More than the account holds: refused, quote stays open.
    const big = await mkQuote('ZMW', { 100: 100 }, { debitAmount: 99_000_000 })
    await denied(pay(big.reference, `QW-B1-${run}`))
    assert.equal(await statusOf(big.reference), 'open')
    // Quotes are server records only: customers and staff cannot write or delete them; payments read none.
    await denied(payload.create({ collection: 'atm-quotes', ...as({ ...owner, collection: 'users' }), data: { reference: 'x' } as never }))
    await denied(payload.update({ collection: 'atm-quotes', id: (await payload.find({ collection: 'atm-quotes', overrideAccess: true, limit: 1 })).docs[0].id, ...asOps1(), data: { status: 'open' } as never }))
    await payload.find({ collection: 'atm-quotes', ...as({ ...owner, collection: 'users' }) }).then(r => assert.equal(r.docs.length, 0), (e: { status?: number }) => assert.equal(e.status, 403))
  })
  await check('Treasury transfers: treasury records, another treasury or finance officer approves and posts; journals land on the named accounts and balance; no account is overdrawn and the scheme is not overpaid; exchange deals post in both currencies; decided transfers are final', async () => {
    const { glBalance } = await import('../../src/lib/ledger')
    const [tr1, tr2, fin, aud, hrT] = [await mkAdmin('treasury', 'try-1'), await mkAdmin('treasury', 'try-2'), await mkAdmin('finance', 'try-fin'), await mkAdmin('audit', 'try-aud'), await mkAdmin('hr', 'try-hr')]
    const st = (u: { id: number }) => as({ ...u, collection: 'admins' })
    // Money on the settlement bank and in the vault, from customers' deposits.
    const tu = await mkUser('try-cust'), ta = await mkAccount(tu.id as number, 994)
    await postDeposit(payload, undefined, { accountId: ta.id, amount: 5_000_000, method: 'bank-transfer', externalReference: `TRY-B-${run}` })
    await postDeposit(payload, undefined, { accountId: ta.id, amount: 300_000, method: 'cash', externalReference: `TRY-C-${run}` })
    const g = (code: string, c = 'ZMW') => glBalance(payload, undefined, code as never, c as never)
    const mk = (u: { id: number }, data: Record<string, unknown>) => payload.create({ collection: 'treasury-transfers', ...st(u), data: { reason: 'Cash-in-transit collection', ...data } as never })
    const decide = (u: { id: number }, id: unknown, status: string, decisionNote?: string) => payload.update({ collection: 'treasury-transfers', id: id as number, ...st(u), data: { status, ...(decisionNote ? { decisionNote } : {}) } as never })
    // Who records.
    await denied(mk(fin, { kind: 'vault-to-bank', currency: 'ZMW', amountMajor: '1000.00' }))
    await denied(mk(hrT, { kind: 'vault-to-bank', currency: 'ZMW', amountMajor: '1000.00' }))
    await assert.rejects(mk(tr1, { kind: 'vault-to-bank', currency: 'USD', amountMajor: '10.00' }), /not available in US dollar|no account 1030/)
    await assert.rejects(mk(tr1, { kind: 'bank-to-mobile', currency: 'ZAR', amountMajor: '10.00' }), /no account 1040/)
    await assert.rejects(mk(tr1, { kind: 'vault-to-bank', currency: 'ZMW', amountMajor: '-5' }), /Enter the amount/)
    await assert.rejects(mk(tr1, { kind: 'fx-deal', sellCurrency: 'ZMW', buyCurrency: 'ZMW', sellAmountMajor: '1', buyAmountMajor: '1' }), /another/)
    await assert.rejects(mk(tr1, { kind: 'fx-deal', sellCurrency: 'ZMW', buyCurrency: 'USD', sellAmountMajor: '1', buyAmountMajor: '1', buyAccount: '1030' }), /cannot be bought into account 1030/)
    // Vault to bank: K1 000.
    const [v0, b0] = [await g('1010'), await g('1030')]
    const x = await mk(tr1, { kind: 'vault-to-bank', currency: 'ZMW', amountMajor: '1000.00', status: 'posted', requestedBy: tr2.id })
    assert.deepEqual([x.status, x.amount, String((x.requestedBy as { id?: number })?.id ?? x.requestedBy)], ['pending', 100_000, String(tr1.id)])
    assert.equal((await payload.findByID({ collection: 'treasury-transfers', id: x.id, ...st(aud) })).id, x.id)
    await denied(payload.findByID({ collection: 'treasury-transfers', id: x.id, ...st(hrT) }))
    await assert.rejects(decide(tr1, x.id, 'approved'), /different staff member/)
    await assert.rejects(decide(fin, x.id, 'rejected'), /why/)
    await denied(decide(aud, x.id, 'approved'))
    const done = await decide(fin, x.id, 'approved')
    assert.equal(done.status, 'posted')
    assert.deepEqual([await g('1010') - v0, await g('1030') - b0], [-100_000, 100_000])
    const je = (await payload.find({ collection: 'journal-entries', overrideAccess: true, where: { reference: { equals: `JE-${x.reference}` } } })).docs[0]
    assert.equal(je.source, 'treasury')
    assert.deepEqual(je.lines.map(l => [l.code, l.debit ?? 0, l.credit ?? 0]), [['1030', 100_000, 0], ['1010', 0, 100_000]])
    await assert.rejects(decide(tr2, x.id, 'rejected', 'changed my mind'), /already been decided/)
    // Not enough money: refused at approval, nothing moves, still pending.
    const big = await mk(tr1, { kind: 'bank-to-mobile', currency: 'ZMW', amountMajor: '9999999.00' })
    await assert.rejects(decide(tr2, big.id, 'approved'), /Not enough on 1030/)
    assert.equal((await payload.findByID({ collection: 'treasury-transfers', id: big.id, overrideAccess: true })).status, 'pending')
    assert.equal(await g('1030') - b0, 100_000)
    const scheme = await mk(tr1, { kind: 'scheme-settlement', currency: 'ZMW', amountMajor: '1.00' })
    if ((await g('2400')) < 100) await assert.rejects(decide(tr2, scheme.id, 'approved'), /Not enough on 2400/)
    await decide(tr2, big.id, 'rejected', 'Larger than the bank balance')
    // Payouts paused: no treasury move.
    const paused = await mk(tr1, { kind: 'bank-to-mobile', currency: 'ZMW', amountMajor: '10.00' })
    process.env.PAYOUTS_PAUSED = 'true'
    try { await assert.rejects(decide(tr2, paused.id, 'approved'), /paused/i) } finally { delete process.env.PAYOUTS_PAUSED }
    const okMobile = await decide(tr2, paused.id, 'approved'); assert.equal(okMobile.status, 'posted')
    // Exchange deal: sell K10 000 from the bank, buy US$365 into the vault.
    const [z1970, u1970, uVault, zBank] = [await g('1970'), await g('1970', 'USD'), await g('1010', 'USD'), await g('1030')]
    const deal = await mk(tr1, { kind: 'fx-deal', sellCurrency: 'ZMW', sellAmountMajor: '10000.00', sellAccount: '1030', buyCurrency: 'USD', buyAmountMajor: '365.00', buyAccount: '1010', counterparty: 'Dealing bank', externalReference: 'DT-77' })
    assert.deepEqual([deal.sellAmount, deal.buyAmount, deal.rate], [1_000_000, 36_500, '0.0365'])
    const posted = await decide(fin, deal.id, 'approved')
    assert.equal(posted.journalReference, `JE-${deal.reference}-ZMW,JE-${deal.reference}-USD`)
    assert.deepEqual([await g('1970') - z1970, await g('1970', 'USD') - u1970, await g('1010', 'USD') - uVault, await g('1030') - zBank], [1_000_000, -36_500, 36_500, -1_000_000])
    const rec = await reconcile(payload); assert.deepEqual(rec.checks.filter(c => !c.ok).map(c => c.name), [])
    await denied(payload.delete({ collection: 'treasury-transfers', id: deal.id, ...st(tr1) }))
  })
  await check('Settlement reconciliation: treasury or finance records a statement; it is matched by reference, batch and amount; outstanding items carry forward; approval by another officer needs every unmatched item explained and a note for any difference; statements are reconciled in date order; nothing is posted', async () => {
    const { computeReconciliation } = await import('../../src/lib/settlement-recon-server')
    const { lusakaDay, addDays, CARRIED_BASE } = await import('../../src/lib/settlement-recon')
    const [tr1, tr2, fin, aud, ops, hrR] = [await mkAdmin('treasury', 'rec-1'), await mkAdmin('treasury', 'rec-2'), await mkAdmin('finance', 'rec-fin'), await mkAdmin('audit', 'rec-aud'), await mkAdmin('operations', 'rec-ops'), await mkAdmin('hr', 'rec-hr')]
    const st = (u: { id: number }) => as({ ...u, collection: 'admins' })
    const today = lusakaDay(new Date())
    const cu = await mkUser('rec-cust'), ca = await mkAccount(cu.id as number, 993)
    await postDeposit(payload, undefined, { accountId: ca.id, amount: 5_000_000, method: 'bank-transfer', externalReference: `REC-B-${run}` })
    await postDeposit(payload, undefined, { accountId: ca.id, amount: 123_457, method: 'bank-transfer', externalReference: `REC-Q-${run}` })
    const jeOf = async (ref: string) => {
      const tx = (await payload.find({ collection: 'transactions', overrideAccess: true, limit: 1, where: { reference: { equals: ref } } })).docs[0]
      return (await payload.find({ collection: 'journal-entries', overrideAccess: true, limit: 1, where: { transaction: { equals: tx.id } } })).docs[0]
    }
    const [d1, d2] = [await jeOf(`DEP-REC-B-${run}`), await jeOf(`DEP-REC-Q-${run}`)]
    const journalsBefore = (await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs
    const mk = (u: { id: number }, data: Record<string, unknown>) => payload.create({ collection: 'settlement-reconciliations', ...st(u), data: { account: '1030', currency: 'ZMW', counterparty: 'Settlement bank', ...data } as never })
    const upd = (u: { id: number }, id: unknown, data: Record<string, unknown>) => payload.update({ collection: 'settlement-reconciliations', id: id as number, ...st(u), data: data as never })
    const csv = (rows: string[]) => ['date,reference,amount,description', ...rows].join('\n')

    // An earlier statement: one bank charge the ledger does not have yet. It balances (the charge explains the difference).
    const e1From = addDays(today, -40), e1To = addDays(today, -35)
    const early = { statementReference: `ST-E1-${run}`, periodFrom: e1From, periodTo: e1To, openingMajor: '0', closingMajor: '-10.00', statementCsv: csv([`${e1To},OLDCHG-${run},-10.00,Monthly fee`]) }
    // Who records, and what is refused.
    for (const u of [aud, ops, hrR]) await denied(mk(u, early))
    await assert.rejects(mk(tr1, { ...early, currency: 'ZAR', account: '1040' }), /kept in ZMW only/)
    await assert.rejects(mk(tr1, { ...early, closingMajor: '-9.00' }), /does not add up/)
    await assert.rejects(mk(tr1, { ...early, periodTo: addDays(today, 1) }), /future/)
    await assert.rejects(mk(tr1, { ...early, statementCsv: 'when,what\n1,2' }), /header row/)
    const e1 = await mk(tr1, { ...early, status: 'approved', preparedBy: tr2.id, reference: 'REC-FAKE' })
    assert.match(String(e1.reference), /^REC-[0-9A-F]{10}$/)
    assert.deepEqual([e1.status, String((e1.preparedBy as { id?: number })?.id ?? e1.preparedBy), e1.opening, e1.closing], ['open', String(tr1.id), 0, -1000])
    await assert.rejects(mk(fin, early), /already been recorded/)
    const r1 = e1.result as { summary: { unexplainedDifference: number; unexplainedItems: string[] }; unmatchedLines: { line: number }[] }
    assert.deepEqual([r1.summary.unexplainedDifference, r1.summary.unexplainedItems, e1.balanced], [0, ['L1'], true])
    // Readers.
    assert.equal((await payload.findByID({ collection: 'settlement-reconciliations', id: e1.id, ...st(ops) })).id, e1.id)
    assert.equal((await payload.findByID({ collection: 'settlement-reconciliations', id: e1.id, ...st(aud) })).id, e1.id)
    await denied(payload.findByID({ collection: 'settlement-reconciliations', id: e1.id, ...st(hrR) }))
    // Deciding: not the preparer, not audit or operations; a rejection needs a reason; unexplained items block approval.
    await assert.rejects(upd(tr1, e1.id, { status: 'approved' }), /different staff member/)
    await denied(upd(aud, e1.id, { status: 'approved' }))
    await denied(upd(ops, e1.id, { status: 'approved' }))
    await assert.rejects(upd(fin, e1.id, { status: 'rejected' }), /why/)
    await assert.rejects(upd(fin, e1.id, { status: 'approved' }), /Explain every unmatched line/)
    await assert.rejects(upd(tr2, e1.id, { explanationInput: 'L1: fee' }), /Only the preparer/)
    await assert.rejects(upd(tr1, e1.id, { explanationInput: 'L1: no' }), /5 to 200/)
    await upd(tr1, e1.id, { explanationInput: 'L1: monthly fee, to be booked with an adjustment against suspense' })
    const e1ok = await upd(fin, e1.id, { status: 'approved' })
    assert.deepEqual([e1ok.status, e1ok.balanced, String((e1ok.decidedBy as { id?: number })?.id ?? e1ok.decidedBy)], ['approved', true, String(fin.id)])
    await assert.rejects(upd(tr1, e1.id, { explanationInput: 'L1: changed afterwards' }), /already been decided/)

    // This period: the first deposit by reference, the second by amount and date, a bank charge not in the ledger, and
    // the earlier fee carried forward as C1. The statement closes 1.00 away from what explains it.
    const lines = [`${today},DEP-REC-B-${run},50000.00,Customer EFT`, `${today},CHG-${run},-25.17,Service fee`, `${today},BANKREF-${run},1234.57,Incoming transfer`]
    const sum = 5_000_000 - 2_517 + 123_457
    const probe = await computeReconciliation(payload, undefined, { account: '1030', currency: 'ZMW', periodFrom: addDays(today, -1), periodTo: today, closing: 0, lines: lines.map((l, i) => { const [date, reference, amount, description] = l.split(','); return { line: i + 1, date, reference, description, amount: Math.round(Number(amount) * 100) } }), manual: [], explanations: {} })
    const fair = probe.summary.ledgerClosing - probe.summary.inTransit + probe.summary.notInLedger
    const closing = fair - 100
    const a = await mk(tr1, { statementReference: `ST-A-${run}`, periodFrom: addDays(today, -1), periodTo: today, openingMajor: ((closing - sum) / 100).toFixed(2), closingMajor: (closing / 100).toFixed(2), statementCsv: csv(lines) })
    const ra = a.result as { carriedFrom: string; matches: { lines: number[]; journals: string[]; rule: string }[]; unmatchedLines: { line: number }[]; unmatchedItems: { journalReference: string; journalId: string }[]; summary: { unexplainedDifference: number; unexplainedItems: string[]; difference: number; inTransit: number; notInLedger: number } }
    assert.equal(ra.carriedFrom, e1.reference)
    assert.deepEqual(ra.matches.find(m => m.lines[0] === 1), { lines: [1], journals: [d1.reference], rule: 'reference', amount: 5_000_000 })
    assert.deepEqual(ra.matches.find(m => m.lines[0] === 3)?.journals, [d2.reference])
    assert.deepEqual(ra.unmatchedLines.map(l => l.line).sort((x, y) => x - y), [2, CARRIED_BASE + 1])
    assert.equal(ra.summary.notInLedger, -2_517 - 1_000)
    assert.equal(ra.summary.unexplainedDifference, 100, 'the statement is 1.00 off')
    assert.equal(ra.summary.difference - (ra.summary.inTransit - ra.summary.notInLedger), 100)
    assert.ok(!ra.unmatchedItems.some(i => i.journalReference === d1.reference || i.journalReference === d2.reference))
    // A bad manual match is refused and changes nothing.
    await assert.rejects(upd(tr1, a.id, { manualMatchInput: `2 = JE-NOPE-${run}` }), /not an unreconciled ledger item/)
    await assert.rejects(upd(tr1, a.id, { manualMatchInput: `2 = ${d1.reference}` }), /lines total -25.17 but the journals total 50000.00/)
    const why = ['L2: service fee, adjustment requested', 'C1: monthly fee from the earlier statement, adjustment requested', ...ra.unmatchedItems.map(i => `${i.journalReference}: other settlement activity in the test run`)].join('\n')
    const a2 = await upd(tr1, a.id, { explanationInput: why })
    assert.deepEqual((a2.result as typeof ra).summary.unexplainedItems, [])
    await assert.rejects(upd(tr2, a.id, { status: 'approved' }), /unexplained difference/)
    await upd(tr1, a.id, { differenceNote: 'Statement 1.00 short: query raised with the settlement bank (ticket 4411)' })
    const aok = await upd(tr2, a.id, { status: 'approved', decisionNote: 'Checked' })
    assert.deepEqual([aok.status, aok.balanced], ['approved', false])
    assert.ok((aok.result as { matchedJournalIds: string[] }).matchedJournalIds.includes(String(d1.id)))

    // Statements are reconciled in date order; an earlier one can no longer be approved.
    const late = await mk(tr1, { statementReference: `ST-OLD-${run}`, periodFrom: addDays(today, -70), periodTo: addDays(today, -65), openingMajor: '0', closingMajor: '5.00', statementCsv: csv([`${addDays(today, -66)},INT-${run},5.00,Interest`]) })
    await upd(tr1, late.id, { explanationInput: 'L1: interest received, to be booked' })
    await assert.rejects(upd(fin, late.id, { status: 'approved' }), /date order/)
    const rej = await upd(fin, late.id, { status: 'rejected', decisionNote: 'Superseded by later statements' })
    assert.equal(rej.status, 'rejected')
    // Nothing was posted, the books still reconcile, and nobody deletes a reconciliation.
    assert.equal((await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs, journalsBefore)
    const rec = await reconcile(payload); assert.deepEqual(rec.checks.filter(c => !c.ok).map(c => c.name), [])
    await denied(payload.delete({ collection: 'settlement-reconciliations', id: a.id, ...st(tr1) }))
  })
  await check('Books scenario: a dual-country day of business on its own throwaway database matches the hand-worked figures, the independent SQL audit passes, a recovery drill restores the same bank from an encrypted backup; the audit catches a tampered balance', async () => {
    const { execFileSync } = await import('node:child_process')
    const { copyFileSync, rmSync } = await import('node:fs')
    const file = `/tmp/books-${run}-${process.pid}.db`
    rmSync(file, { force: true })
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production', BANKING_LIVE: 'true', DATABASE_URL: `file:${file}`, PAYLOAD_SECRET: `test-${(await import('node:crypto')).randomBytes(24).toString('hex')}` }
    try {
      execFileSync('pnpm', ['payload', 'migrate'], { env, stdio: 'pipe', timeout: 300_000 })
      const out = execFileSync('pnpm', ['payload', 'run', 'tests/integration/books-scenario.run.ts'], { env, encoding: 'utf8', stdio: 'pipe', timeout: 300_000 })
      assert.match(out, /BOOKS SCENARIO OK/)
      // Recovery drill on the same database: encrypted backup, restore to a new file, same bank.
      const drill = execFileSync(process.execPath, ['--no-warnings', 'scripts/dr-drill.mjs', '--db', file, '--json'], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, BACKUP_ENCRYPTION_KEY: (await import('node:crypto')).randomBytes(32).toString('hex') } })
      const report = JSON.parse(drill) as { ok: boolean; steps: { name: string; ok: boolean }[] }
      assert.deepEqual(report.steps.filter(x => !x.ok).map(x => x.name), [])
      assert.equal(report.ok, true)
      // The audit is not vacuous: one tampered balance on a copy is caught.
      const bad = `${file}.tampered`
      copyFileSync(file, bad)
      const { DatabaseSync } = await import('node:sqlite')
      const d = new DatabaseSync(bad)
      d.exec(`UPDATE accounts SET balance = balance + 1 WHERE id = (SELECT MIN(id) FROM accounts)`)
      d.close()
      let failed = ''
      try { execFileSync(process.execPath, ['--no-warnings', 'scripts/verify-books.mjs', bad], { encoding: 'utf8', stdio: 'pipe' }) } catch (e) { failed = String((e as { stdout?: string }).stdout ?? '') }
      assert.match(failed, /FAIL {2}Every account balance equals its transactions/)
      assert.match(failed, /BOOKS NOT OK/)
      rmSync(bad, { force: true })
    } finally { rmSync(file, { force: true }) }
  })
  await check('Ledger under concurrent load: many customers posting at once on their own throwaway database lose and double nothing; money is conserved and the independent audit passes', async () => {
    const { execFileSync } = await import('node:child_process')
    const { rmSync } = await import('node:fs')
    const file = `/tmp/ledger-load-${run}-${process.pid}.db`
    rmSync(file, { force: true })
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production', BANKING_LIVE: 'true', DATABASE_URL: `file:${file}`, PAYLOAD_SECRET: `test-${(await import('node:crypto')).randomBytes(24).toString('hex')}`, LOAD_CUSTOMERS: '20', LOAD_OPERATIONS: '400', LOAD_CONCURRENCY: '20' }
    try {
      execFileSync('pnpm', ['payload', 'migrate'], { env, stdio: 'pipe', timeout: 300_000 })
      const out = execFileSync('pnpm', ['payload', 'run', 'tests/integration/ledger-load.run.ts'], { env, encoding: 'utf8', stdio: 'pipe', timeout: 600_000 })
      const line = out.split('\n').find(l => l.startsWith('LEDGER LOAD '))
      assert.ok(line, 'no load result')
      const r = JSON.parse(line!.slice('LEDGER LOAD '.length)) as { conserved: boolean; books: string; counts: { errors: number; transfer: number; retry: number } }
      assert.deepEqual([r.conserved, r.books, r.counts.errors], [true, 'OK', 0])
      assert.ok(r.counts.transfer > 100 && r.counts.retry > 10, 'the load ran transfers and retried requests')
    } finally { rmSync(file, { force: true }) }
  })
  await check('Security incident register: who records and reads, append-only action log, required reports with deadlines from detection, reports fixed once made, closing needs root cause, resolution and every report; closed is final', async () => {
    const [co, au, hr, ops] = [await mkAdmin('compliance', 'inc-co'), await mkAdmin('audit', 'inc-au'), await mkAdmin('hr', 'inc-hr'), await mkAdmin('operations', 'inc-ops')]
    const st = (u: { id: number }) => as({ ...u, collection: 'admins' })
    const detectedAt = new Date(Date.now() - 30 * 3_600_000).toISOString()
    const base = { title: 'Phishing site imitating Manshya', category: 'phishing', severity: 'high', owner: co.id, detectedAt, countries: ['ZM', 'ZA'], personalData: true, cyber: true, summary: 'Customers report a look-alike sign-in page.' }
    // Who may record it.
    await denied(payload.create({ collection: 'security-incidents', ...st(hr), data: base as never }))
    await denied(payload.create({ collection: 'security-incidents', ...as({ ...(await mkUser('inc-cust')), collection: 'users' }), data: base as never }))
    await assert.rejects(payload.create({ collection: 'security-incidents', ...st(ops), data: { ...base, owner: undefined } as never }), /needs an owner/)
    await assert.rejects(payload.create({ collection: 'security-incidents', ...st(ops), data: { ...base, detectedAt: new Date(Date.now() + 86_400_000).toISOString() } as never }), /future/)
    const inc = await payload.create({ collection: 'security-incidents', ...st(ops), data: { ...base, status: 'closed', reference: 'FAKE', timeline: [{ note: 'First look', at: '2001-01-01T00:00:00.000Z', by: co.id }] } as never })
    assert.match(String(inc.reference), /^SEC-\d{8}-[0-9A-F]{6}$/)
    assert.equal(inc.status, 'open', 'a new incident starts open')
    assert.equal(String((inc.reportedBy as { id?: number })?.id ?? inc.reportedBy), String(ops.id))
    assert.equal((inc.timeline as { by: unknown; at: string }[])[0].at !== '2001-01-01T00:00:00.000Z', true, 'the server stamps the time')
    const rows = inc.notifications as { id: string; authority: string; dueAt: string }[]
    assert.deepEqual(rows.map(r => r.authority), ['zm-dpc', 'zm-data-subjects', 'zm-boz', 'za-regulator', 'za-data-subjects', 'za-saps'])
    assert.equal(rows[0].dueAt, new Date(Date.parse(detectedAt) + 24 * 3_600_000).toISOString())
    // Readers: compliance, operations, audit; not HR.
    assert.equal((await payload.findByID({ collection: 'security-incidents', id: inc.id, ...st(au) })).id, inc.id)
    await denied(payload.findByID({ collection: 'security-incidents', id: inc.id, ...st(hr) }))
    await denied(payload.update({ collection: 'security-incidents', id: inc.id, ...st(au), data: { title: 'x' } as never }))
    // Action log: append only.
    const tl = inc.timeline as { id: string; note: string; at: string; by: unknown }[]
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { timeline: [{ ...tl[0], note: 'rewritten' }] } as never }), /cannot be changed/)
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { timeline: [] } as never }), /cannot be changed/)
    const step = await payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { status: 'contained', timeline: [...tl, { note: 'Takedown requested from host' }] } as never })
    assert.deepEqual((step.timeline as { note: string }[]).map(e => e.note), ['First look', 'Takedown requested from host', 'Status changed from open to contained.'])
    // Detection time fixed; reports can be made, then are fixed.
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { detectedAt: new Date().toISOString() } as never }), /fixed/)
    const made = (step.notifications as { id: string; authority: string }[]).map(r => r.authority === 'zm-dpc' ? { ...r, notifiedAt: new Date().toISOString(), reference: 'DPC-2026-77' } : r)
    const s2 = await payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { notifications: made } as never })
    const dpc = (s2.notifications as { authority: string; reference: string; by: unknown }[]).find(r => r.authority === 'zm-dpc')!
    assert.equal(dpc.reference, 'DPC-2026-77'); assert.equal(String((dpc.by as { id?: number })?.id ?? dpc.by), String(co.id))
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { notifications: (s2.notifications as { authority: string }[]).map(r => r.authority === 'zm-dpc' ? { ...r, reference: 'changed' } : r) } as never }), /already made/)
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { notifications: (s2.notifications as { authority: string }[]).filter(r => r.authority !== 'za-saps') } as never }), /cannot be removed/)
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { notifications: (s2.notifications as { authority: string; dueAt: string }[]).map(r => r.authority === 'za-saps' ? { ...r, dueAt: new Date(Date.now() + 9e8).toISOString() } : r) } as never }), /deadline/)
    // Closing: operations cannot; compliance needs root cause, resolution and every report settled.
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(ops), data: { status: 'closed', rootCause: 'a', resolution: 'b' } as never }), /Only compliance/)
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { status: 'closed' } as never }), /root cause/)
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { status: 'closed', rootCause: 'Look-alike domain', resolution: 'Taken down' } as never }), /Record or mark as not required/)
    const settled = (s2.notifications as { authority: string }[]).map(r => r.authority === 'zm-dpc' ? r : r.authority === 'za-saps' ? { ...r, notRequired: true } : { ...r, notifiedAt: new Date().toISOString(), reference: `REF-${r.authority}` })
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { status: 'closed', rootCause: 'Look-alike domain', resolution: 'Taken down', notifications: settled } as never }), /reason/)
    const closed = await payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { status: 'closed', rootCause: 'Look-alike domain', resolution: 'Taken down', notifications: settled.map(r => (r as { notRequired?: boolean }).notRequired ? { ...r, reason: 'No offence against the bank\u2019s systems: reported by the domain host' } : r) } as never })
    assert.equal(closed.status, 'closed'); assert.ok(closed.closedAt)
    assert.equal(String((closed.closedBy as { id?: number })?.id ?? closed.closedBy), String(co.id))
    // Closed is final; nobody deletes.
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { status: 'resolved' } as never }), /cannot be reopened/)
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...st(co), data: { lessons: 'x' } as never }), /cannot be changed/)
    await denied(payload.delete({ collection: 'security-incidents', id: inc.id, ...st(co) }))
  })
  await check('Staff roles: each role reaches only the records its job needs; customer data is closed to HR, treasury, bank admins and system operators; only super admins delete customers or applications', async () => {
    const roles = ['operations', 'teller', 'compliance', 'support', 'hr', 'treasury', 'finance', 'audit', 'bank-admin', 'branch-admin', 'risk', 'system-operator', 'super-admin'] as const
    const staffOf = Object.fromEntries(await Promise.all(roles.map(async r => [r, await mkAdmin(r, `matrix-${r}`)]))) as Record<typeof roles[number], { id: number }>
    // Which roles may read each collection (super admins always may).
    const expected: Record<string, string[]> = {
      users: ['operations', 'compliance', 'support', 'teller', 'branch-admin', 'risk', 'audit'],
      accounts: ['operations', 'compliance', 'support', 'teller', 'branch-admin', 'risk', 'finance', 'audit'],
      transactions: ['operations', 'compliance', 'support', 'teller', 'branch-admin', 'risk', 'finance', 'audit'],
      holds: ['operations', 'compliance', 'support', 'risk', 'finance', 'audit'],
      'application-documents': ['operations', 'compliance', 'audit'],
      applications: ['operations', 'compliance', 'support', 'audit'],
      beneficiaries: ['operations', 'compliance', 'support', 'audit'],
      cards: ['operations', 'compliance', 'support', 'audit'],
      'withdrawal-requests': ['operations', 'compliance', 'support', 'audit'],
      'support-requests': ['operations', 'compliance', 'support', 'audit'],
      'journal-entries': ['operations', 'compliance', 'finance', 'treasury', 'audit', 'bank-admin', 'risk'],
      'risk-flags': ['operations', 'compliance', 'risk', 'audit'],
      'compliance-log': ['compliance', 'audit'],
      'staff-security-events': ['compliance', 'audit', 'bank-admin'],
      'fx-rates': ['treasury', 'operations', 'compliance', 'finance', 'audit', 'bank-admin', 'risk'],
      'gateway-messages': ['operations', 'compliance', 'risk', 'system-operator', 'audit'],
      'atm-sessions': ['operations', 'compliance', 'system-operator', 'audit'],
      'security-incidents': ['compliance', 'operations', 'system-operator', 'risk', 'bank-admin', 'audit'],
      'card-transactions': ['operations', 'compliance', 'support', 'risk', 'audit'],
      'devices': ['support', 'compliance', 'risk', 'operations', 'audit'],
      'treasury-transfers': ['treasury', 'finance', 'audit', 'compliance', 'bank-admin', 'risk'],
    }
    const problems: string[] = []
    for (const [collection, allowed] of Object.entries(expected)) {
      for (const role of roles) {
        const ok = await payload.find({ collection: collection as never, ...as({ ...staffOf[role], collection: 'admins' }), limit: 1, depth: 0 }).then(() => true, () => false)
        const should = role === 'super-admin' || allowed.includes(role)
        if (ok !== should) problems.push(`${role} ${ok ? 'can' : 'cannot'} read ${collection}`)
      }
    }
    assert.deepEqual(problems, [])
    // Writing customer records: only operations and compliance edit customers and applications; nobody but a super
    // admin deletes them; HR, treasury, finance, audit, teller and support cannot edit a customer.
    const cust = await mkUser('matrix-cust')
    for (const role of ['teller', 'support', 'hr', 'treasury', 'finance', 'audit', 'bank-admin', 'branch-admin', 'risk', 'system-operator'] as const) {
      await denied(payload.update({ collection: 'users', id: cust.id, ...as({ ...staffOf[role], collection: 'admins' }), data: { name: 'Changed' } as never }))
    }
    await payload.update({ collection: 'users', id: cust.id, ...as({ ...staffOf.operations, collection: 'admins' }), data: { name: 'Changed by ops' } as never })
    for (const role of ['operations', 'compliance', 'support'] as const) {
      await denied(payload.delete({ collection: 'users', id: cust.id, ...as({ ...staffOf[role], collection: 'admins' }) }))
    }
    // Site images: customers and most staff cannot upload or delete; operations can.
    await denied(payload.delete({ collection: 'media', where: { id: { equals: -1 } }, ...as({ ...cust, collection: 'users' }) }))
    await denied(payload.delete({ collection: 'media', where: { id: { equals: -1 } }, ...as({ ...staffOf.finance, collection: 'admins' }) }))
    await payload.delete({ collection: 'media', where: { id: { equals: -1 } }, ...as({ ...staffOf.operations, collection: 'admins' }) })
    // Support requests: support answers them; finance cannot.
    await denied(payload.update({ collection: 'support-requests', where: { id: { equals: -1 } }, ...as({ ...staffOf.finance, collection: 'admins' }), data: { status: 'closed' } as never }))
    // Customers still read only their own records.
    const ownAccount = await mkAccount(cust.id as number, 986)
    const mine = await payload.find({ collection: 'accounts', ...as({ ...cust, collection: 'users' }), depth: 0 })
    assert.deepEqual(mine.docs.map(d => d.id), [ownAccount.id])
  })
  await check('Extra staff roles: a bank admin manages staff below it (recorded) but never super admins, bank admins, its own role, or another person\u2019s email or password; a branch admin supervises only its own branch; risk reviews flags; a system operator records incidents but cannot close them or read customers', async () => {
    const tl = await import('../../src/lib/teller')
    const mfa = await import('../../src/lib/staff-mfa-server')
    const [ba, root2, ba2, opsX] = [await mkAdmin('bank-admin', 'xr-ba'), await mkAdmin('super-admin', 'xr-root'), await mkAdmin('bank-admin', 'xr-ba2'), await mkAdmin('operations', 'xr-ops')]
    const A = (u: { id: number }) => as({ ...u, collection: 'admins' })
    const events = async (adminId: unknown, event: string) => (await payload.find({ collection: 'staff-security-events', overrideAccess: true, depth: 0, where: { and: [{ admin: { equals: adminId } }, { event: { equals: event } }] } })).docs
    // Bank admin: creates staff below it, never a super admin or bank admin; each creation is recorded with who did it.
    const created = await payload.create({ collection: 'admins', ...A(ba), data: { email: `xr-new-${run}@test.local`, password: 'Test-pass-123456!', role: 'teller', branch: 'Ndola Main' } as never })
    assert.deepEqual([created.role, created.branch], ['teller', 'Ndola Main'])
    const ev = await events(created.id, 'staff-created')
    assert.equal(ev.length, 1); assert.equal(String((ev[0].actor as { id?: number })?.id ?? ev[0].actor), String(ba.id))
    for (const role of ['super-admin', 'bank-admin']) await assert.rejects(payload.create({ collection: 'admins', ...A(ba), data: { email: `xr-${role}-${run}@test.local`, password: 'Test-pass-123456!', role } as never }), /cannot create a super admin/)
    // Changing a role and branch is recorded; promoting to super admin or bank admin, or touching one, is refused.
    await payload.update({ collection: 'admins', id: created.id, ...A(ba), data: { role: 'branch-admin', branch: 'Ndola Main' } as never })
    const ch = await events(created.id, 'staff-role-changed')
    assert.equal(ch.length, 1); assert.match(String(ch[0].detail), /role teller → branch-admin/)
    await assert.rejects(payload.update({ collection: 'admins', id: created.id, ...A(ba), data: { role: 'super-admin' } as never }), /cannot make anyone a super admin/)
    await assert.rejects(payload.update({ collection: 'admins', id: root2.id, ...A(ba), data: { branch: 'x' } as never }), /Only a super admin|not allowed|Forbidden|not found/i)
    await assert.rejects(payload.update({ collection: 'admins', id: ba2.id, ...A(ba), data: { role: 'operations' } as never }), /Only a super admin|not allowed|Forbidden|not found/i)
    await assert.rejects(payload.update({ collection: 'admins', id: ba.id, ...A(ba), data: { role: 'operations' } as never }), /own role/)
    await assert.rejects(payload.update({ collection: 'admins', id: root2.id, ...A(root2), data: { role: 'operations' } as never }), /own role/)
    await assert.rejects(payload.update({ collection: 'admins', id: opsX.id, ...A(ba), data: { email: `taken-${run}@test.local` } as never }), /email/)
    await assert.rejects(payload.update({ collection: 'admins', id: opsX.id, ...A(ba), data: { password: 'Another-pass-123456!' } as never }), /password/)
    await assert.rejects(payload.update({ collection: 'admins', id: opsX.id, ...A(opsX), data: { branch: 'Mine' } as never }).then(d => { if ((d as { branch?: string }).branch === 'Mine') throw new Error('branch changed by its owner') ; throw new Error('kept') }), /kept/)
    await denied(payload.delete({ collection: 'admins', id: opsX.id, ...A(ba) }))
    // Bank admin reads staff security events and oversight reports, not customers.
    await payload.find({ collection: 'staff-security-events', ...A(ba), limit: 1 })
    await denied(payload.find({ collection: 'users', ...A(ba), limit: 1 }))
    await denied(payload.find({ collection: 'accounts', ...A(ba), limit: 1 }))
    // Two-step sign-in reset: a bank admin resets staff it manages, never a super admin or bank admin.
    const actor = { ...(await payload.findByID({ collection: 'admins', id: ba.id, overrideAccess: true, depth: 0 })), collection: 'admins', _sid: TEST_SID }
    await mfa.resetMfa(payload, actor as never, `xr-ops-${run}@test.local`, 'Phone replaced, checked by call-back', null)
    await assert.rejects(mfa.resetMfa(payload, actor as never, `xr-root-${run}@test.local`, 'Phone replaced, checked by call-back', null), /Only a super admin resets/)
    await assert.rejects(mfa.resetMfa(payload, actor as never, `xr-ba2-${run}@test.local`, 'Phone replaced, checked by call-back', null), /Only a super admin resets/)

    // Branch admin: supervises drawers at its own branch only; a teller with a branch always opens drawers there.
    const [tA, tB, brA] = [await mkAdmin('teller', 'xr-ta'), await mkAdmin('teller', 'xr-tb'), await mkAdmin('branch-admin', 'xr-bra')]
    await payload.update({ collection: 'admins', id: tA.id, overrideAccess: true, data: { branch: 'Lusaka East' } as never })
    await payload.update({ collection: 'admins', id: brA.id, overrideAccess: true, data: { branch: 'Lusaka East' } as never })
    const TA = { id: tA.id, role: 'teller', branch: 'Lusaka East' }, TB = { id: tB.id, role: 'teller', branch: null }, BRA = { id: brA.id, role: 'branch-admin', branch: 'Lusaka East' }, OPSX = { id: opsX.id, role: 'operations' }
    const da = await tl.openDrawer(payload, TA, { branch: 'Somewhere else' })
    assert.equal(da.branch, 'Lusaka East')
    const db = await tl.openDrawer(payload, TB, { branch: 'Kitwe Central' })
    const fa = await tl.recordTellerTransaction(payload, TA, { kind: 'float-in', amount: 10_000 })
    const fb = await tl.recordTellerTransaction(payload, TB, { kind: 'float-in', amount: 10_000 })
    await assert.rejects(tl.decideTellerTransaction(payload, BRA, { id: fb.id, decision: 'approve' }), /another branch/)
    await assert.rejects(tl.decideTellerTransaction(payload, { ...BRA, branch: null }, { id: fa.id, decision: 'approve' }), /another branch/)
    assert.equal((await tl.decideTellerTransaction(payload, BRA, { id: fa.id, decision: 'approve' })).status, 'posted')
    assert.equal((await tl.decideTellerTransaction(payload, OPSX, { id: fb.id, decision: 'approve' })).status, 'posted')
    const seen = await payload.find({ collection: 'teller-drawers', ...as({ ...brA, branch: 'Lusaka East', collection: 'admins' }), depth: 0, limit: 100 })
    assert.ok(seen.docs.length >= 1 && seen.docs.every(d => d.branch === 'Lusaka East'), 'a branch admin sees only its branch')
    const moves = await payload.find({ collection: 'teller-transactions', ...as({ ...brA, branch: 'Lusaka East', collection: 'admins' }), depth: 0, limit: 100 })
    assert.ok(moves.docs.some(m => String(m.id) === String(fa.id)) && !moves.docs.some(m => String(m.id) === String(fb.id)))
    await denied(payload.find({ collection: 'teller-drawers', ...as({ ...brA, branch: null, collection: 'admins' }), limit: 1 }))
    await tl.requestDrawerClose(payload, TA, { countedCash: 10_000 })
    await tl.requestDrawerClose(payload, TB, { countedCash: 10_000 })
    await assert.rejects(tl.decideDrawerClose(payload, BRA, { drawerId: db.id, decision: 'approve' }), /another branch/)
    assert.equal((await tl.decideDrawerClose(payload, BRA, { drawerId: da.id, decision: 'approve' })).status, 'closed')
    assert.equal((await tl.decideDrawerClose(payload, OPSX, { drawerId: db.id, decision: 'approve' })).status, 'closed')

    // Risk: reads money records and reviews risk flags; cannot restrict accounts or edit customers.
    const rk = await mkAdmin('risk', 'xr-risk')
    const ru = await mkUser('xr-cust'), racc = await mkAccount(ru.id as number, 958)
    const flag = await payload.create({ collection: 'risk-flags', overrideAccess: true, data: { rule: 'large-transfer', account: racc.id, detail: 'Test flag' } as never })
    const reviewed = await payload.update({ collection: 'risk-flags', id: flag.id, ...A(rk), data: { status: 'cleared', note: 'Known salary payment' } as never })
    assert.equal(reviewed.status, 'cleared')
    await payload.find({ collection: 'transactions', ...A(rk), limit: 1 })
    await denied(payload.create({ collection: 'account-restrictions', ...A(rk), data: { account: racc.id, kind: 'no-debits', reason: 'Suspected account takeover' } as never }))
    // System operator: ATM network and payment rails; records technical incidents, cannot close them; no customer records.
    const so = await mkAdmin('system-operator', 'xr-so')
    await payload.find({ collection: 'atms', ...A(so), limit: 1 })
    await payload.find({ collection: 'gateway-messages', ...A(so), limit: 1 })
    for (const c of ['users', 'accounts', 'transactions', 'journal-entries', 'devices']) await denied(payload.find({ collection: c as never, ...A(so), limit: 1 }))
    const inc = await payload.create({ collection: 'security-incidents', ...A(so), data: { title: 'Payment rail certificate expired', category: 'outage', severity: 'medium', detectedAt: new Date(Date.now() - 3_600_000).toISOString(), countries: ['ZM'], summary: 'EFT messages refused for 20 minutes.' } as never })
    await assert.rejects(payload.update({ collection: 'security-incidents', id: inc.id, ...A(so), data: { status: 'closed', rootCause: 'Expired certificate', resolution: 'Renewed' } as never }), /Only compliance/)
  })
  await check('Staff two-step sign-in: no staff rights until the session is confirmed; set-up, replay, recovery codes, lockout, reset and secrets', async () => {
    const mfa = await import('../../src/lib/staff-mfa-server')
    const totp = await import('../../src/lib/totp')
    const created = await payload.create({ collection: 'admins', overrideAccess: true, data: { email: `mfa-new-${run}@test.local`, password: 'Test-pass-123456!', role: 'operations' } as never })
    const load = async (sid: string) => ({ ...(await payload.findByID({ collection: 'admins', id: created.id, overrideAccess: true, depth: 0 })), collection: 'admins', _sid: sid }) as never as { id: number; mfaSecret?: string; mfaLockedUntil?: string | null; mfaRecovery?: string[] }
    // Signed in with a password only: no staff access to anything, even with a role; only their own admin record.
    let me = await load('mfa-s1')
    await denied(payload.find({ collection: 'accounts', ...as(me) }))
    await denied(payload.find({ collection: 'users', ...as(me) }))
    await denied(payload.find({ collection: 'risk-flags', ...as(me) }))
    assert.equal((await payload.find({ collection: 'admins', ...as(me) })).docs.length, 1, 'only their own record')
    await denied(payload.update({ collection: 'admins', id: me.id, ...as(me), data: { role: 'super-admin' } as never }))
    // Set-up: a wrong code is refused; the right one enrols, confirms this session and returns 10 recovery codes once.
    const { secret } = await mfa.startSetup(payload, me as never, '1.1.1.1')
    const plain = secret.replace(/ /g, '')
    await assert.rejects(mfa.confirmSetup(payload, me as never, '000000', null), /does not match/)
    const first = totp.totpAt(plain, totp.stepOf())
    const { recoveryCodes } = await mfa.confirmSetup(payload, me as never, first, '1.1.1.1')
    assert.equal(recoveryCodes.length, 10)
    me = await load('mfa-s1')
    assert.ok(me.mfaSecret && !me.mfaSecret.includes(plain), 'the secret is stored sealed')
    assert.ok((me.mfaRecovery ?? []).every(h => !recoveryCodes.includes(h)), 'recovery codes stored as hashes')
    await payload.find({ collection: 'accounts', ...as(me), limit: 1 })
    await assert.rejects(mfa.startSetup(payload, me as never, null), /already set up/)
    // A new sign-in (new session) starts without rights; the code already used cannot be used again.
    me = await load('mfa-s2')
    await denied(payload.find({ collection: 'accounts', ...as(me) }))
    await assert.rejects(mfa.confirmSession(payload, me as never, first, null), /does not match/)
    // A recovery code works once.
    await mfa.confirmSession(payload, me as never, recoveryCodes[0].toLowerCase(), null)
    me = await load('mfa-s2')
    await payload.find({ collection: 'accounts', ...as(me), limit: 1 })
    me = await load('mfa-s3')
    await assert.rejects(mfa.confirmSession(payload, me as never, recoveryCodes[0], null), /does not match/)
    // Five wrong codes lock the second step for 15 minutes, even for the right code.
    for (let i = 0; i < 3; i++) await assert.rejects(mfa.confirmSession(payload, me as never, '111111', null), /does not match/)
    await assert.rejects(mfa.confirmSession(payload, me as never, '111111', null), /locked/)
    me = await load('mfa-s3')
    assert.ok(me.mfaLockedUntil && Date.parse(me.mfaLockedUntil) > Date.now())
    await assert.rejects(mfa.confirmSession(payload, me as never, recoveryCodes[1], null), /Too many wrong codes/)
    // Staff cannot read or set the second-step fields through the API, even a super admin.
    const boss = await mkAdmin('super-admin', 'mfa-boss')
    const viaApi = await payload.findByID({ collection: 'admins', id: created.id, ...as(boss) }) as unknown as Record<string, unknown>
    for (const f of ['mfaSecret', 'mfaPendingSecret', 'mfaRecovery', 'mfaSessions', 'mfaLastStep', 'mfaFailures']) assert.equal(viaApi[f], undefined, `${f} readable`)
    await payload.update({ collection: 'admins', id: created.id, ...as(boss), data: { mfaSessions: [{ sid: 'mfa-s9', at: new Date().toISOString() }] } as never })
    await denied(payload.find({ collection: 'accounts', ...as(await load('mfa-s9')) }))
    // Reset: only a confirmed super admin, never their own, with a reason; recorded with who did it.
    const opsUser = await mkAdmin('operations', 'mfa-ops')
    await assert.rejects(mfa.resetMfa(payload, opsUser as never, `mfa-new-${run}@test.local`, 'Lost phone, checked in person', null), /Only a super admin/)
    await assert.rejects(mfa.resetMfa(payload, { ...boss, collection: 'admins', _sid: 'not-confirmed' } as never, `mfa-new-${run}@test.local`, 'Lost phone, checked in person', null), /Only a super admin/)
    await assert.rejects(mfa.resetMfa(payload, { ...boss, collection: 'admins' } as never, `mfa-new-${run}@test.local`, 'short', null), /at least 10/)
    await assert.rejects(mfa.resetMfa(payload, { ...boss, collection: 'admins' } as never, (boss as { email: string }).email, 'Lost phone, checked in person', null), /Another super admin/)
    await mfa.resetMfa(payload, { ...boss, collection: 'admins' } as never, `mfa-new-${run}@test.local`, 'Lost phone, checked in person', null)
    me = await load('mfa-s1')
    assert.equal(me.mfaSecret ?? null, null)
    await denied(payload.find({ collection: 'accounts', ...as(me) }))
    const events = (await payload.find({ collection: 'staff-security-events', overrideAccess: true, limit: 50, where: { admin: { equals: created.id } } })).docs.map(e => e.event)
    for (const e of ['mfa-setup-started', 'mfa-enrolled', 'mfa-confirmed', 'recovery-used', 'mfa-failed', 'mfa-locked', 'mfa-reset'].filter(x => x !== 'mfa-confirmed')) assert.ok(events.includes(e as never), `event ${e} recorded`)
    const reset = (await payload.find({ collection: 'staff-security-events', overrideAccess: true, where: { and: [{ admin: { equals: created.id } }, { event: { equals: 'mfa-reset' } }] } })).docs[0]
    assert.equal(String(typeof reset.actor === 'object' ? reset.actor?.id : reset.actor), String(boss.id))
    // The log is read-only, even for a super admin.
    await denied(payload.delete({ collection: 'staff-security-events', id: reset.id, ...as(boss) }))
    await denied(payload.update({ collection: 'staff-security-events', id: reset.id, ...as(boss), data: { detail: 'x' } }))
    await denied(payload.create({ collection: 'staff-security-events', ...as(boss), data: { admin: created.id, event: 'mfa-confirmed' } }))
  })
  await check('Fraud scoring: takeover pattern stopped with nothing posted, compliance release lets it through once, reviews flagged, velocity limits, held requests stopped before reserving', async () => {
    const fraud = await import('../../src/lib/fraud')
    const { createHeldRequest } = await import('../../src/lib/ledger')
    const officer = await mkAdmin('compliance', 'fraud-officer')
    const asOfficer = as({ ...officer, collection: 'admins' })
    const now = () => new Date().toISOString()
    const mkActive = (owner: number, n: number) => payload.create({ collection: 'accounts', overrideAccess: true, context: { ledger: true }, data: { accountNumber: mkAccountNumber(n), owner, status: 'active', type: 'Everyday' } as never })
    const newDevice = { firstSeenAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), trustedBy: 'code' }
    const victim = await mkUser('fraud-victim'), va = await mkActive(victim.id as number, 981)
    const payee = await mkUser('fraud-payee'), pa = await mkActive(payee.id as number, 982)
    await postDeposit(payload, undefined, { accountId: va.id, amount: 160_000, method: 'cash', externalReference: `fraud-v-${run}` })
    await payload.update({ collection: 'users', id: victim.id, overrideAccess: true, data: { contactChangedAt: now() } as never })
    const send = (key: string) => postTransfer(payload, { fromAccountNumber: va.accountNumber, toAccountNumber: pa.accountNumber, amount: 150_000, narrative: 'x', idempotencyKey: key, ownerId: victim.id, fraud: { channel: 'transfer', device: newDevice } })
    // Contact changed today + new device + new recipient + empties a new account: stopped, nothing posted.
    await assert.rejects(send(`fr-${run}-1`), (e: Error) => { assert.equal(e.message, fraud.FRAUD_BLOCK_MESSAGE); return true })
    assert.equal(await balance(va.id as number), 160_000); assert.equal(await balance(pa.id as number), 0)
    const fp = fraud.fingerprintOf({ channel: 'transfer', accountId: va.id as number, counterparty: pa.accountNumber, amount: 150_000 })
    const flags = async () => (await payload.find({ collection: 'risk-flags', overrideAccess: true, where: { and: [{ rule: { equals: 'fraud-blocked' } }, { fingerprint: { equals: fp } }] } as never })).docs
    assert.equal((await flags()).length, 1); assert.ok(((await flags())[0] as { score: number }).score >= 70)
    assert.ok((await payload.count({ collection: 'notifications', overrideAccess: true, where: { and: [{ owner: { equals: victim.id } }, { title: { equals: 'Payment stopped for your protection' } }] } as never })).totalDocs >= 1)
    // A retry is stopped again and adds no second open flag.
    await assert.rejects(send(`fr-${run}-2`), (e: Error) => { assert.equal(e.message, fraud.FRAUD_BLOCK_MESSAGE); return true })
    assert.equal((await flags()).length, 1)
    const flag = (await flags())[0] as { id: number }
    // Customers cannot touch flags; compliance cannot rewrite the score or fingerprint, and must record a note to release.
    await denied(payload.update({ collection: 'risk-flags', id: flag.id, ...as({ ...victim, collection: 'users' }), data: { status: 'cleared' } as never }))
    await denied(payload.update({ collection: 'risk-flags', id: flag.id, ...asOfficer, data: { status: 'cleared', note: 'ok' } as never }))
    await payload.update({ collection: 'risk-flags', id: flag.id, ...asOfficer, data: { score: 0, fingerprint: 'other' } as never }).catch(() => null)
    assert.equal(((await flags())[0] as { score: number }).score >= 70, true, 'score kept')
    const cleared = await payload.update({ collection: 'risk-flags', id: flag.id, ...asOfficer, data: { status: 'cleared', note: 'Called the customer on the number we hold; confirmed.' } as never }) as { clearedBy?: unknown; clearedAt?: string }
    assert.equal(String(typeof cleared.clearedBy === 'object' && cleared.clearedBy ? (cleared.clearedBy as { id: number }).id : cleared.clearedBy), String(officer.id)); assert.ok(cleared.clearedAt)
    await denied(payload.update({ collection: 'risk-flags', id: flag.id, ...asOfficer, data: { status: 'open' } as never }))
    // Released: the same payment goes through once, and the release is used up in the posting's transaction.
    await send(`fr-${run}-3`)
    assert.equal(await balance(va.id as number), 10_000); assert.equal(await balance(pa.id as number), 150_000)
    assert.ok(((await payload.findByID({ collection: 'risk-flags', id: flag.id, overrideAccess: true })) as { releaseUsedAt?: string }).releaseUsedAt)
    const again = await inLedgerTransaction(payload, undefined, req => fraud.assessOutflow(payload, req, { ownerId: victim.id as number, accountId: va.id as number, amount: 150_000, currency: 'ZMW', available: 10_000, context: { channel: 'transfer', counterparty: pa.accountNumber, device: newDevice } }))
    assert.equal(again.released, false, 'a release lets one payment through')

    // Review: contact changed + new recipient, a small amount: sent, and flagged for compliance.
    const rev = await mkUser('fraud-review'), ra = await mkActive(rev.id as number, 983)
    await postDeposit(payload, undefined, { accountId: ra.id, amount: 500_000, method: 'cash', externalReference: `fraud-r-${run}` })
    await payload.update({ collection: 'users', id: rev.id, overrideAccess: true, data: { contactChangedAt: now() } as never })
    const sent = await postTransfer(payload, { fromAccountNumber: ra.accountNumber, toAccountNumber: pa.accountNumber, amount: 5_000, narrative: 'x', idempotencyKey: `frr-${run}`, ownerId: rev.id, fraud: { channel: 'transfer', device: null } })
    const review = (await payload.find({ collection: 'risk-flags', overrideAccess: true, where: { and: [{ rule: { equals: 'fraud-review' } }, { account: { equals: ra.id } }] } as never })).docs[0] as { transactionReference?: string; score: number } | undefined
    assert.ok(review && review.score >= 40 && review.score < 70); assert.equal(review!.transactionReference, sent.transaction.reference)

    // Velocity: over the 10-minute limit is refused, whatever the score.
    const fast = await mkUser('fraud-fast'), fa = await mkActive(fast.id as number, 984)
    await postDeposit(payload, undefined, { accountId: fa.id, amount: 100_000, method: 'cash', externalReference: `fraud-f-${run}` })
    const before = process.env.FRAUD_MAX_PAYMENTS_10MIN
    process.env.FRAUD_MAX_PAYMENTS_10MIN = '2'
    try {
      const pay = (i: number) => postTransfer(payload, { fromAccountNumber: fa.accountNumber, toAccountNumber: pa.accountNumber, amount: 1_000, narrative: 'x', idempotencyKey: `frv-${run}-${i}`, ownerId: fast.id, fraud: { channel: 'transfer', device: null } })
      await pay(1); await pay(2)
      await assert.rejects(pay(3), /a lot of payments in a short time/)
      assert.equal(await balance(fa.id as number), 98_000)
    } finally { if (before === undefined) delete process.env.FRAUD_MAX_PAYMENTS_10MIN; else process.env.FRAUD_MAX_PAYMENTS_10MIN = before }

    // A stopped withdrawal request reserves nothing and creates no request.
    const wd = await mkUser('fraud-wd'), wa = await mkActive(wd.id as number, 985)
    await postDeposit(payload, undefined, { accountId: wa.id, amount: 200_000, method: 'cash', externalReference: `fraud-w-${run}` })
    await payload.update({ collection: 'users', id: wd.id, overrideAccess: true, data: { contactChangedAt: now() } as never })
    await assert.rejects(createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: wa.id, amount: 190_000, reference: `WD-FR${run}`, data: { owner: wd.id, payoutMethod: 'bank-account', payoutDetails: 'Bank X 123' }, fraud: { channel: 'withdrawal', counterparty: 'Bank X 123', device: newDevice } }), (e: Error) => { assert.equal(e.message, fraud.FRAUD_BLOCK_MESSAGE); return true })
    assert.equal((await payload.count({ collection: 'holds', overrideAccess: true, where: { account: { equals: wa.id } } })).totalDocs, 0)
    assert.equal((await payload.count({ collection: 'withdrawal-requests', overrideAccess: true, where: { reference: { equals: `WD-FR${run}` } } })).totalDocs, 0)
    // Customers cannot set their own contact-change time.
    await payload.update({ collection: 'users', id: wd.id, ...as({ ...wd, collection: 'users' }), data: { contactChangedAt: null } as never }).catch(() => null)
    assert.ok(((await payload.findByID({ collection: 'users', id: wd.id, overrideAccess: true })) as { contactChangedAt?: string }).contactChangedAt)
  })
  await check('Devices: first device trusted, a new device is limited until confirmed or a day old, revoked devices are not trusted, sign-ins and failures are logged, nobody edits the records', async () => {
    const dev = await import('../../src/lib/devices')
    const u = await mkUser('devices'), other = await mkUser('devices-other')
    const phone = dev.newDeviceId(), laptop = dev.newDeviceId()
    const first = await dev.recordSignIn(payload, { userId: u.id as number, deviceId: phone, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile', ip: '41.1.1.1' })
    assert.equal(first.isNew, false, 'the first device is not reported as new'); assert.equal(first.device.status, 'trusted')
    await dev.requireTrustedDevice(payload, u.id as number, phone)
    const second = await dev.recordSignIn(payload, { userId: u.id as number, deviceId: laptop, userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0', ip: '102.2.2.2' })
    assert.equal(second.isNew, true); assert.equal(second.label, 'Chrome on Windows')
    await denied(dev.requireTrustedDevice(payload, u.id as number, laptop))
    await denied(dev.requireTrustedDevice(payload, u.id as number, undefined))
    await denied(dev.requireTrustedDevice(payload, u.id as number, dev.newDeviceId()))
    // Another customer's device id is never used for this customer.
    await denied(dev.requireTrustedDevice(payload, other.id as number, phone))
    await assert.rejects(dev.recordSignIn(payload, { userId: other.id as number, deviceId: phone, userAgent: null, ip: null }), /device-id-in-use/)
    // A day later the new device is trusted without a code.
    await payload.update({ collection: 'devices', id: second.device.id, overrideAccess: true, data: { firstSeenAt: new Date(Date.now() - 25 * 3_600_000).toISOString() } as never })
    await dev.requireTrustedDevice(payload, u.id as number, laptop)
    // Revoked: never trusted, whatever its age.
    await payload.update({ collection: 'devices', id: first.device.id, overrideAccess: true, data: { status: 'revoked' } as never })
    await denied(dev.requireTrustedDevice(payload, u.id as number, phone))
    // Sign-ins are logged; a failure for an unknown email keeps only a keyed hash.
    assert.equal((await payload.count({ collection: 'login-events', overrideAccess: true, where: { and: [{ user: { equals: u.id } }, { outcome: { equals: 'success' } }] } })).totalDocs, 2)
    assert.equal(await dev.recordFailedSignIn(payload, { email: `nobody-${run}@example.com`, userAgent: null, ip: '1.2.3.4' }), null)
    const unknown = (await payload.find({ collection: 'login-events', overrideAccess: true, sort: '-createdAt', limit: 1 })).docs[0]
    assert.equal(unknown.user ?? null, null); assert.ok(unknown.emailHash && !String(unknown.emailHash).includes('@'))
    // Customers and staff cannot create, edit or delete devices or sign-in records.
    const asUser = { ...u, collection: 'users' } as never
    await denied(payload.update({ collection: 'devices', id: second.device.id, overrideAccess: false, user: asUser, data: { status: 'trusted' } as never }))
    await denied(payload.create({ collection: 'devices', overrideAccess: false, user: asUser, data: { user: u.id, idHash: 'x' } as never }))
    await denied(payload.update({ collection: 'login-events', id: unknown.id, overrideAccess: false, user: asOps1().user, data: { outcome: 'success' } as never }))
    await denied(payload.delete({ collection: 'login-events', id: unknown.id, overrideAccess: false, user: asOps1().user }))
  })
  await check('Devices: a signed-in browser with no device record is recorded as new (never trusted automatically), so the wait or a code can trust it; another customer\'s device id is not reused', async () => {
    const dev = await import('../../src/lib/devices')
    const legacy = await mkUser('devices-legacy'), stranger = await mkUser('devices-stranger')
    // A session from before devices were recorded: no cookie, no record. Before, sensitive actions were refused for good.
    await denied(dev.requireTrustedDevice(payload, legacy.id as number, undefined))
    const a = await dev.adoptDevice(payload, { userId: legacy.id as number, deviceId: undefined, userAgent: 'Mozilla/5.0 (iPhone) Safari/604.1', ip: '41.2.2.2' })
    assert.ok(dev.validDeviceId(a.id))
    assert.equal(a.device.status, 'new')
    await denied(dev.requireTrustedDevice(payload, legacy.id as number, a.id))
    // Seen again: the same record, not a second one.
    const again = await dev.adoptDevice(payload, { userId: legacy.id as number, deviceId: a.id, userAgent: null, ip: null })
    assert.equal(String(again.device.id), String(a.device.id))
    assert.equal((await payload.count({ collection: 'devices', overrideAccess: true, where: { user: { equals: legacy.id } } })).totalDocs, 1)
    // A day later it is trusted (the usual rule); or a code confirms it at once.
    await payload.update({ collection: 'devices', id: a.device.id, overrideAccess: true, data: { firstSeenAt: new Date(Date.now() - 25 * 3_600_000).toISOString() } as never })
    await dev.requireTrustedDevice(payload, legacy.id as number, a.id)
    // A cookie holding another customer's device id gets a fresh id and a new, untrusted record.
    const theirs = dev.newDeviceId()
    await dev.recordSignIn(payload, { userId: stranger.id as number, deviceId: theirs, userAgent: null, ip: null })
    const b = await dev.adoptDevice(payload, { userId: legacy.id as number, deviceId: theirs, userAgent: null, ip: null })
    assert.notEqual(b.id, theirs)
    assert.equal(b.device.status, 'new')
    await dev.requireTrustedDevice(payload, stranger.id as number, theirs)
    await denied(dev.requireTrustedDevice(payload, legacy.id as number, theirs))
  })
  await check('money goes to someone else only through a saved beneficiary; own accounts need none', async () => {
    const asUser = { ...sender, collection: 'users' } as never
    await assert.rejects(transferTarget(payload, asUser, { toAccountNumber: oAcc.accountNumber }), /beneficiary first/)
    const own = await payload.create({ collection: 'accounts', overrideAccess: true, depth: 0, context: { ledger: true }, data: { accountNumber: mkAccountNumber(963), owner: sender.id, status: 'active', type: 'Savings' } as never })
    assert.deepEqual((await transferTarget(payload, asUser, { toAccountNumber: own.accountNumber })).own, true)
    const saved = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: sender.id, name: 'Other person', kind: 'manshya', accountNumber: oAcc.accountNumber } as never })
    assert.equal((await transferTarget(payload, asUser, { beneficiaryId: saved.id })).accountNumber, oAcc.accountNumber)
    // Someone else's beneficiary, a removed one, or the wrong kind for a payout is never accepted.
    const theirs = await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: { owner: other.id, name: 'Sender', kind: 'manshya', accountNumber: sAcc.accountNumber } as never })
    await assert.rejects(transferTarget(payload, asUser, { beneficiaryId: theirs.id }))
    assert.equal(await savedBeneficiary(payload, asUser, saved.id, ['bank-account', 'mobile-money']), null)
    await payload.update({ collection: 'beneficiaries', id: saved.id, overrideAccess: true, depth: 0, data: { removedAt: new Date().toISOString() } })
    await assert.rejects(transferTarget(payload, asUser, { beneficiaryId: saved.id }))
  })
}

// Last: it fences the shared connection on purpose, then resets it.
await check('a rollback that cannot be confirmed fences the database instead of letting work run inside it', async () => {
  const ok = { execute: async (q: unknown) => { if (q === 'BEGIN') return; return } }
  await rollbackOrFence(payload, ok as never)
  assert.equal(isFenced(), false, 'a confirmed rollback must not fence')
  const stuck = { execute: async (q: unknown) => { if (q === 'BEGIN') throw new Error('cannot start a transaction within a transaction'); return } }
  await rollbackOrFence(payload, stuck as never)
  assert.equal(isFenced(), true)
  await assert.rejects(payload.count({ collection: 'accounts', overrideAccess: true }), (e: unknown) => /Database connection unavailable/.test(String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message)))
  resetFenceForTests()
  assert.ok((await payload.count({ collection: 'accounts', overrideAccess: true })).totalDocs > 0)
})

let failed = 0
for (const [name, ok, msg] of results) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      ${msg}`}`); if (!ok) failed++ }
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
