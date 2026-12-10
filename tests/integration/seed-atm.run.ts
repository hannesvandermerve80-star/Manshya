// Run on the same DB as seed-demo: creates one test ATM with a known key. Test use only.
import { getPayload } from 'payload'
import config from '../../src/payload.config'
const payload = await getPayload({ config })
await payload.create({ collection: 'atms', overrideAccess: true, data: {
  terminalId: 'MAN-TEST1', displayName: 'Test ATM, Manda Hill', status: 'online', acceptsDeposits: true,
  location: { address: 'Manda Hill Mall', city: 'Lusaka', siteType: 'mall' }, cash: { notes20: 50, notes50: 50, notes100: 50 },
  newTerminalKey: 'atm-test-key-0123456789abcdef0123456789abcdef',
} as never })
console.log('seeded ATM MAN-TEST1')
process.exit(0)
