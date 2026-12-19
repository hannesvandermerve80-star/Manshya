/**
 * A day of dual-country business on a throwaway database, checked against figures worked out by hand (below) and then
 * audited by scripts/verify-books.mjs, which reads the database with SQL and uses none of the application's code.
 *
 *   NODE_ENV=production BANKING_LIVE=true DATABASE_URL=file:/tmp/books.db PAYLOAD_SECRET=… pnpm payload migrate
 *   NODE_ENV=production BANKING_LIVE=true DATABASE_URL=file:/tmp/books.db PAYLOAD_SECRET=… pnpm payload run tests/integration/books-scenario.run.ts
 *
 * Never point it at a database with real customers: it creates customers, accounts and money movements.
 *
 * The day (kwacha K, rand R; minor units in brackets):
 *  1. Chanda (Zambia) has a kwacha Everyday, a kwacha Savings and a rand Everyday account. Thandi (South Africa) has a
 *     rand Everyday account.
 *  2. Chanda pays in K5,000.00 cash (500 000) and K12,345.67 by bank transfer (1 234 567). Thandi pays in R8,000.00 by
 *     bank transfer (800 000).
 *  3. Chanda moves K2,000.00 (200 000) from Everyday to Savings.
 *  4. Treasury approves 1 ZMW = 0.6875 ZAR, fee 0.5% with a K5.00 minimum. Chanda sends K1,000.00 (100 000) to her rand
 *     account: fee max(500, ceil(100 000 × 0.005) = 500) = 500; debit 100 500; received floor(100 000 × 0.6875) = 68 750.
 *  5. Chanda withdraws K300.00 (30 000) to her bank account. Thandi withdraws R500.00 (50 000) to hers.
 *  6. Chanda's loan of K10,000.00 (1 000 000) over 12 months at 18% is paid out: instalment
 *     ceil(1 000 000 × 0.015 / (1 − 1.015^−12)) = 91 680 (exact: 91 679.99…), total 1 100 160, interest 100 160.
 *     She repays two instalments (183 360): 916 800 still owed.
 *  7. Savings interest of K12.34 (1 234) is paid to Chanda's Savings.
 *  8. Treasury moves K1,000.00 (100 000) from the vault to the settlement bank (maker-checker).
 *
 * Expected at the end:
 *  - Chanda Everyday: 500 000 + 1 234 567 − 200 000 − 100 500 − 30 000 + 1 000 000 − 183 360 = 2 220 707
 *  - Chanda Savings: 200 000 + 1 234 = 201 234
 *  - Chanda rand: 68 750. Thandi rand: 800 000 − 50 000 = 750 000
 *  - Kwacha: vault 1010 = 500 000 − 100 000 = 400 000; settlement bank 1030 = 1 234 567 − 30 000 + 100 000 = 1 304 567;
 *    loans 1200 = 1 100 160 − 183 360 = 916 800; unearned interest 2300 = 100 160; FX income 4300 = 500;
 *    FX position 1970 = −100 000 (kwacha bought from the customer: a credit); interest expense 5100 = 1 234.
 *  - Rand: settlement bank 1030 = 800 000 − 50 000 = 750 000; FX position 1970 = 68 750 (rand paid to the customer).
 */
import { getPayload } from 'payload'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import config from '../../src/payload.config'
import { luhnCheckDigit } from '../../src/lib/money'
import { postDeposit, postTransfer, postWithdrawal, postLoanDisbursement, postLoanRepayment, postInterest, glBalance } from '../../src/lib/ledger'
import { reconcile } from '../../src/lib/gl'

const db = String(process.env.DATABASE_URL ?? '')
if (!/^file:\/tmp\//.test(db) && process.env.BOOKS_SCENARIO_ANY_DB !== 'true') throw new Error('Run the books scenario only on a throwaway database under /tmp.')
if (process.env.BANKING_LIVE !== 'true') throw new Error('Set BANKING_LIVE=true.')
process.env.ACCOUNT_CURRENCIES_ZM = 'ZMW,ZAR'

const payload = await getPayload({ config })
const run = Date.now().toString().slice(-6)
const SID = 'books-scenario'
const number = (n: number) => { const b = `10${run}${String(n).padStart(3, '0')}`; return `${b}${luhnCheckDigit(b)}` }
const staff = async (role: string, n: string) => {
  const a = await payload.create({ collection: 'admins', overrideAccess: true, data: { email: `${n}-${run}@books.local`, password: 'Books-pass-123456!', role, mfaEnabledAt: new Date().toISOString(), mfaSessions: [{ sid: SID, at: new Date().toISOString() }] } as never })
  return { ...a, collection: 'admins', _sid: SID } as never
}
const user = (n: string, jurisdiction: 'ZM' | 'ZA') => payload.create({ collection: 'users', overrideAccess: true, data: { email: `${n.toLowerCase().replace(/[^a-z]+/g, '-')}-${run}@books.local`, password: 'Books-pass-123456!', name: n, jurisdiction } as never })
const account = (owner: unknown, n: number, type: string, currency: string) => payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: number(n), owner: (owner as { id: number }).id, status: 'active', type, currency } as never })
const bal = async (a: { id: number | string }) => (await payload.findByID({ collection: 'accounts', id: a.id, overrideAccess: true, depth: 0 })).balance ?? 0

// 1. Customers and accounts.
const chanda = await user('Chanda Mwale', 'ZM'), thandi = await user('Thandi Nkosi', 'ZA')
const cEvery = await account(chanda, 1, 'Everyday', 'ZMW'), cSave = await account(chanda, 2, 'Savings', 'ZMW'), cRand = await account(chanda, 3, 'Everyday', 'ZAR')
const tRand = await account(thandi, 4, 'Everyday', 'ZAR')
// 2. Money in.
await postDeposit(payload, undefined, { accountId: cEvery.id, amount: 500_000, method: 'cash', externalReference: `BK-CASH-${run}` })
await postDeposit(payload, undefined, { accountId: cEvery.id, amount: 1_234_567, method: 'bank-transfer', externalReference: `BK-EFT-${run}` })
await postDeposit(payload, undefined, { accountId: tRand.id, amount: 800_000, method: 'bank-transfer', externalReference: `BK-ZAR-${run}` })
// 3. Own transfer.
await postTransfer(payload, { fromAccountNumber: cEvery.accountNumber!, toAccountNumber: cSave.accountNumber!, amount: 200_000, narrative: 'To savings', idempotencyKey: `bk-own-${run}`, ownerId: chanda.id as number })
// 4. Rate, maker-checker, then the cross-currency transfer.
const [t1, t2, fin] = [await staff('treasury', 'bk-t1'), await staff('treasury', 'bk-t2'), await staff('finance', 'bk-fin')]
const rate = await payload.create({ collection: 'fx-rates', overrideAccess: false, user: t1, data: { from: 'ZMW', to: 'ZAR', rate: '0.6875', feeBps: 50, feeMinimumMajor: 5, source: `Books scenario ${run}` } as never })
await payload.update({ collection: 'fx-rates', id: rate.id, overrideAccess: false, user: t2, data: { status: 'approved' } as never })
const fx = await postTransfer(payload, { fromAccountNumber: cEvery.accountNumber!, toAccountNumber: cRand.accountNumber!, amount: 100_000, narrative: 'To my rand account', idempotencyKey: `bk-fx-${run}`, ownerId: chanda.id as number })
assert.equal(fx.transaction.fx?.receivedAmount, 68_750)
// 5. Withdrawals.
await postWithdrawal(payload, undefined, { accountId: cEvery.id, amount: 30_000, reference: `BKW-${run}`, payout: 'bank-account' })
await postWithdrawal(payload, undefined, { accountId: tRand.id, amount: 50_000, reference: `BKWZ-${run}`, payout: 'bank-account' })
// 6. Loan.
const loan = await payload.create({ collection: 'loan-applications', overrideAccess: true, data: { reference: `BKL-${run}`, owner: chanda.id, account: cEvery.id, amount: 1_000_000, termMonths: 12, purpose: 'business', employment: 'Trader', monthlyIncome: 800_000 } as never })
const { loanInstalment } = await import('../../src/lib/loans')
const instalment = loanInstalment(1_000_000, 12, 18)
assert.equal(instalment, 91_680)
await postLoanDisbursement(payload, undefined, { accountId: cEvery.id, amount: 1_000_000, loanReference: loan.reference!, totalRepayable: instalment * 12, loan: { id: loan.id, interestRatePct: 18, monthlyInstalment: instalment, disbursedBy: (fin as { id: number }).id } })
for (const k of [1, 2]) await postLoanRepayment(payload, undefined, { accountId: cEvery.id, amount: instalment, loanReference: loan.reference!, totalRepayable: instalment * 12, idempotencyKey: `bk-rp-${run}-${k}` })
// 7. Interest.
await postInterest(payload, undefined, { accountId: cSave.id, accountNumber: cSave.accountNumber!, period: `BK-${run}`, amount: 1_234, ratePct: 4 })
// 8. Treasury.
const move = await payload.create({ collection: 'treasury-transfers', overrideAccess: false, user: t1, data: { kind: 'vault-to-bank', currency: 'ZMW', amountMajor: '1000.00', reason: 'Cash-in-transit collection' } as never })
await payload.update({ collection: 'treasury-transfers', id: move.id, overrideAccess: false, user: fin, data: { status: 'approved' } as never })

// The figures worked out by hand.
const checks: [string, number, number][] = [
  ['Chanda Everyday (K)', await bal(cEvery), 2_220_707],
  ['Chanda Savings (K)', await bal(cSave), 201_234],
  ['Chanda rand (R)', await bal(cRand), 68_750],
  ['Thandi rand (R)', await bal(tRand), 750_000],
  ['ZMW 1010 vault', await glBalance(payload, undefined, '1010', 'ZMW'), 400_000],
  ['ZMW 1030 settlement bank', await glBalance(payload, undefined, '1030', 'ZMW'), 1_304_567],
  ['ZMW 1200 loans receivable', await glBalance(payload, undefined, '1200', 'ZMW'), 916_800],
  ['ZMW 2300 unearned interest', await glBalance(payload, undefined, '2300', 'ZMW'), 100_160],
  ['ZMW 4300 FX income', await glBalance(payload, undefined, '4300', 'ZMW'), 500],
  ['ZMW 1970 FX position', await glBalance(payload, undefined, '1970', 'ZMW'), -100_000],
  ['ZMW 5100 interest expense', await glBalance(payload, undefined, '5100', 'ZMW'), 1_234],
  ['ZAR 1030 settlement bank', await glBalance(payload, undefined, '1030', 'ZAR'), 750_000],
  ['ZAR 1970 FX position', await glBalance(payload, undefined, '1970', 'ZAR'), 68_750],
  ['Loan still owed (record)', Number((await payload.findByID({ collection: 'loan-applications', id: loan.id, overrideAccess: true, depth: 0 })).outstanding), 916_800],
]
const wrong = checks.filter(([, actual, expected]) => actual !== expected)
for (const [name, actual, expected] of checks) console.log(`${actual === expected ? 'PASS' : 'FAIL'}  ${name}: ${actual}${actual === expected ? '' : ` (expected ${expected})`}`)
assert.deepEqual(wrong, [], 'figures differ from the hand-worked results')
const rec = await reconcile(payload)
assert.deepEqual(rec.checks.filter(c => !c.ok).map(c => c.name), [], 'the application\u2019s own reconciliation fails')
// The independent audit of the database file.
const out = execFileSync(process.execPath, ['--no-warnings', 'scripts/verify-books.mjs', db.replace(/^file:/, '')], { encoding: 'utf8' })
console.log(out.trim())
assert.match(out, /BOOKS OK/)
console.log('BOOKS SCENARIO OK')
process.exit(0)
