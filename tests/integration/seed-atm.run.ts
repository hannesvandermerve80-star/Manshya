// Run on the same DB as seed-demo, with BANKING_LIVE=true: creates one test ATM with a known key and loads its cash
// through an ATM cash event recorded by one operations user and approved by another, as in production. Test use only.
import { randomBytes } from 'node:crypto'
import { getPayload } from 'payload'
import config from '../../src/payload.config'
const payload = await getPayload({ config })
// Seed staff have passed two-step sign-in for one session, as staff must before acting.
const SID = 'seed-session'
const staff = await Promise.all(['seed-cash-1', 'seed-cash-2'].map(n => payload.create({ collection: 'admins', overrideAccess: true, data: { email: `${n}@test.local`, password: randomBytes(24).toString('hex'), role: 'operations', mfaEnabledAt: new Date().toISOString(), mfaSessions: [{ sid: SID, at: new Date().toISOString() }] } as never })))
const as = (u: { id: number | string }) => ({ user: { ...u, collection: 'admins', _sid: SID } as never, overrideAccess: false as const })
const atm = await payload.create({ collection: 'atms', overrideAccess: true, data: {
  terminalId: 'MAN-TEST1', displayName: 'Test ATM, Manda Hill', status: 'maintenance', acceptsDeposits: true,
  location: { address: 'Manda Hill Mall', city: 'Lusaka', siteType: 'mall' },
  newTerminalKey: 'atm-test-key-0123456789abcdef0123456789abcdef',
  cassettes: [10, 20, 50, 100, 200].map((d, i) => ({ position: `C${i + 1}`, currency: 'ZMW', denomination: d, capacity: 2500, status: 'in-service' })),
} as never })
const ev = await payload.create({ collection: 'atm-cash-events', ...as(staff[0]), data: { atm: atm.id, kind: 'load', lines: [{ position: 'C2', notes: 50 }, { position: 'C3', notes: 50 }, { position: 'C4', notes: 50 }], reason: 'Seed load' } as never })
await payload.update({ collection: 'atm-cash-events', id: ev.id, ...as(staff[1]), data: { status: 'approved' } as never })
await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'online' } as never })
console.log('seeded ATM MAN-TEST1 with K8,500 loaded through an approved ATM cash event')
process.exit(0)
