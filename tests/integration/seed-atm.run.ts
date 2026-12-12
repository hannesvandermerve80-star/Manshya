// Run on the same DB as seed-demo, with BANKING_LIVE=true: creates one test ATM with a known key and loads its cash
// through an ATM cash event recorded by one operations user and approved by another, as in production. Test use only.
import { randomBytes } from 'node:crypto'
import { getPayload } from 'payload'
import config from '../../src/payload.config'
const payload = await getPayload({ config })
const staff = await Promise.all(['seed-cash-1', 'seed-cash-2'].map(n => payload.create({ collection: 'admins', overrideAccess: true, data: { email: `${n}@test.local`, password: randomBytes(24).toString('hex'), role: 'operations' } as never })))
const as = (u: { id: number | string }) => ({ user: { ...u, collection: 'admins' } as never, overrideAccess: false as const })
const atm = await payload.create({ collection: 'atms', overrideAccess: true, data: {
  terminalId: 'MAN-TEST1', displayName: 'Test ATM, Manda Hill', status: 'maintenance', acceptsDeposits: true,
  location: { address: 'Manda Hill Mall', city: 'Lusaka', siteType: 'mall' },
  newTerminalKey: 'atm-test-key-0123456789abcdef0123456789abcdef',
} as never })
const ev = await payload.create({ collection: 'atm-cash-events', ...as(staff[0]), data: { atm: atm.id, kind: 'load', notes: { notes20: 50, notes50: 50, notes100: 50 }, reason: 'Seed load' } as never })
await payload.update({ collection: 'atm-cash-events', id: ev.id, ...as(staff[1]), data: { status: 'approved' } as never })
await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'online' } as never })
console.log('seeded ATM MAN-TEST1 with K8,500 loaded through an approved ATM cash event')
process.exit(0)
