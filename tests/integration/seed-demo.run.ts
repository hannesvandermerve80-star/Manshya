// Local visual-test data only. Run against a throwaway database: DATABASE_URL=file:/tmp/x.db npx payload run tests/integration/seed-demo.run.ts
import { getPayload } from 'payload'
import config from '../../src/payload.config'
import { luhnCheckDigit } from '../../src/lib/money'
import { postDeposit, postPayment } from '../../src/lib/ledger'
const payload = await getPayload({ config })
const mk = (n: number) => { const b = `10${Date.now().toString().slice(-6)}${String(n).padStart(3, '0')}`; return `${b}${luhnCheckDigit(b)}` }
const user = await payload.create({ collection: 'users', overrideAccess: true, data: { email: 'visual@test.local', password: 'Test-pass-123456!', name: 'Chanda Mwila' } as never })
const a = await payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: mk(1), owner: user.id, status: 'approved', type: 'Everyday' } as never })
await postDeposit(payload, undefined, { accountId: a.id, amount: 1_250_000, method: 'cash', externalReference: 'seed1' })
await postDeposit(payload, undefined, { accountId: a.id, amount: 340_000, method: 'cash', externalReference: 'seed2' })
const s = await payload.create({ collection: 'accounts', overrideAccess: true, context: { ledger: true }, data: { accountNumber: mk(2), owner: user.id, status: 'active', type: 'Savings', nickname: 'Emergency fund', savingsTarget: 500_000 } as never })
await postDeposit(payload, undefined, { accountId: s.id, amount: 180_000, method: 'cash', externalReference: 'seed3' })
console.log('seeded', a.accountNumber)
process.exit(0)
