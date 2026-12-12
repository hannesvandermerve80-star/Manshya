// Cut-over check for an existing database: after the general ledger migration, start the app (which runs the
// cut-over and the ATM cash cut-over), then prove the general ledger reconciles with customer balances and that a second start changes nothing.
// Run: DATABASE_URL=file:/path/to/copy.db PAYLOAD_SECRET=... NODE_ENV=production npx payload run tests/integration/gl-cutover.run.ts
import { getPayload } from 'payload'
import config from '../../src/payload.config'
import { ensureAtmCashOpening, ensureGeneralLedger } from '../../src/lib/ledger'
import { reconcile, trialBalance } from '../../src/lib/gl'

const payload = await getPayload({ config }) // onInit runs the cut-over
const count = async () => (await payload.count({ collection: 'journal-entries', overrideAccess: true })).totalDocs
const first = await count()
await ensureGeneralLedger(payload)
await ensureAtmCashOpening(payload)
const second = await count()
const tb = await trialBalance(payload)
const rec = await reconcile(payload)
for (const r of tb.rows.filter(r => r.debits || r.credits)) console.log(`${r.code} ${r.name.padEnd(32)} balance ${r.balance}`)
for (const c of rec.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} (expected ${c.expected}, got ${c.actual})`)
const ok = rec.ok && first === second && tb.totalDebits === tb.totalCredits
console.log(`journals after cut-over ${first}, after a second run ${second}`)
console.log(ok ? 'CUT-OVER OK' : 'CUT-OVER FAILED')
process.exit(ok ? 0 : 1)
