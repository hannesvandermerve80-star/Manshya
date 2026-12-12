// Run on the same DB as seed-demo, with BANKING_LIVE=true: creates one test ATM with a known key and loads its cash
// through the general ledger (vault to cash in ATMs), the same way an approved ATM cash event does. Test use only.
import { getPayload } from 'payload'
import config from '../../src/payload.config'
import { postAtmCashEvent } from '../../src/lib/ledger'
const payload = await getPayload({ config })
const atm = await payload.create({ collection: 'atms', overrideAccess: true, data: {
  terminalId: 'MAN-TEST1', displayName: 'Test ATM, Manda Hill', status: 'commissioning', acceptsDeposits: true,
  location: { address: 'Manda Hill Mall', city: 'Lusaka', siteType: 'mall' },
  newTerminalKey: 'atm-test-key-0123456789abcdef0123456789abcdef',
} as never })
await postAtmCashEvent(payload, undefined, { reference: 'ACE-SEED-MAN-TEST1', atmId: atm.id, kind: 'load', notes: { 20: 50, 50: 50, 100: 50 } })
await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, data: { status: 'online' } as never })
console.log('seeded ATM MAN-TEST1 with K8,500 loaded through the ledger')
process.exit(0)
