// Test use only, on a throwaway database with BANKING_LIVE=true: one customer with a funded everyday account and an
// active card known to the sandbox simulator by the token "tok_sim_cardholder_01". The password is the shared test
// password used by the other seed scripts; this account exists only on throwaway test databases.
import { getPayload } from 'payload'
import config from '../../src/payload.config'
import { postDeposit } from '../../src/lib/ledger'
import { luhnCheckDigit } from '../../src/lib/money'
const payload = await getPayload({ config })
const user = await payload.create({ collection: 'users', overrideAccess: true, data: { email: 'card-sim@test.local', password: 'Test-pass-123456!', name: 'Card Simulator' } as never })
const base = '1099000001'
const account = await payload.create({ collection: 'accounts', overrideAccess: true, data: { accountNumber: `${base}${luhnCheckDigit(base)}`, owner: user.id, status: 'approved', type: 'Everyday' } as never })
await postDeposit(payload, undefined, { accountId: account.id, amount: 100_000, method: 'cash', externalReference: 'CARD-SIM-FUND' })
await payload.create({ collection: 'cards', overrideAccess: true, data: { reference: 'CRDSIM01', owner: user.id, account: account.id, status: 'active', processorRef: 'tok_sim_cardholder_01', last4: '0001', expiry: '12/30' } as never })
console.log('seeded card tok_sim_cardholder_01 on an account holding K1,000.00')
process.exit(0)
