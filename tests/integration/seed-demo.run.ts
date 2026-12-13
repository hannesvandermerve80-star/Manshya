// Local visual-test data only. Run against a throwaway database: DATABASE_URL=file:/tmp/x.db npx payload run tests/integration/seed-demo.run.ts
import { getPayload } from 'payload'
import { hashPin } from '../../src/lib/pin-hash'
import config from '../../src/payload.config'
import { luhnCheckDigit } from '../../src/lib/money'
import { postDeposit, postLoanDisbursement, postPayment } from '../../src/lib/ledger'
const payload = await getPayload({ config })
const mk = (n: number) => { const b = `10${Date.now().toString().slice(-6)}${String(n).padStart(3, '0')}`; return `${b}${luhnCheckDigit(b)}` }
const user = await payload.create({ collection: 'users', overrideAccess: true, data: { email: 'visual@test.local', password: 'Test-pass-123456!', name: 'Chanda Mwila' } as never })
// Test-only App PIN (authorises Cash Send); this account exists only on throwaway test databases.
await payload.update({ collection: 'users', id: user.id, overrideAccess: true, depth: 0, data: { appPinHash: hashPin('482913') } as never })
const a = await payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mk(1), owner: user.id, status: 'approved', type: 'Everyday' } as never })
await postDeposit(payload, undefined, { accountId: a.id, amount: 1_250_000, method: 'cash', externalReference: 'seed1' })
await postDeposit(payload, undefined, { accountId: a.id, amount: 340_000, method: 'cash', externalReference: 'seed2' })
const s = await payload.create({ collection: 'accounts', overrideAccess: true, context: { ledger: true }, data: { accountNumber: mk(2), owner: user.id, status: 'active', type: 'Savings', nickname: 'Emergency fund', savingsTarget: 500_000 } as never })
await postDeposit(payload, undefined, { accountId: s.id, amount: 180_000, method: 'cash', externalReference: 'seed3' })
await payload.create({ collection: 'loan-applications', overrideAccess: true, context: { loanRepayment: true }, data: { reference: 'LN-DEMO0001', owner: user.id, account: a.id, amount: 120_000, termMonths: 12, purpose: 'business', employment: 'Shop owner', monthlyIncome: 500_000, status: 'disbursed', interestRatePct: 24, agreementSigned: true, monthlyInstalment: 11_348, totalRepayable: 136_176, outstanding: 136_176, disbursedAt: new Date().toISOString() } as never })
// Book the full receivable (principal plus unearned interest), as a real payout does, so the demo ledger reconciles.
await postLoanDisbursement(payload, undefined, { accountId: a.id, amount: 120_000, loanReference: 'LN-DEMO0001', totalRepayable: 136_176 })
console.log('seeded', a.accountNumber)
process.exit(0)
