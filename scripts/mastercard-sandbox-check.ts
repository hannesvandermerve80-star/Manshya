/**
 * Calls the Mastercard Processing Debit SANDBOX with the configured keys and reports the outcome of its documented test
 * cases: a STIP balance update that succeeds, and account contract 10001, which the sandbox answers with
 * ACCOUNT_CONTRACT_DOES_NOT_EXIST. Prints results only, never key material.
 *
 *   node --import ./tests/helpers/ts-resolve.mjs --env-file=.env.mastercard.local scripts/mastercard-sandbox-check.ts
 */
import { sandboxConfig, updateStipBalance } from '../src/lib/mastercard/processing'

const cfg = sandboxConfig()
if (!cfg.ok) { console.error(`Not configured: ${cfg.reason}`); process.exit(2) }
let failed = 0
const ok = await updateStipBalance(cfg.config, { accountContractId: 60001, balanceNgwee: 100_111 })
console.log(ok.ok ? `PASS  STIP balance update accepted (204), correlation ${ok.correlationId ?? '-'}` : `FAIL  expected 204, got ${ok.status} ${ok.reasonCode}: ${ok.description}`)
if (!ok.ok) failed++
const missing = await updateStipBalance(cfg.config, { accountContractId: 10001, balanceNgwee: 100_111 })
const expected = !missing.ok && missing.status === 404 && missing.reasonCode === 'ACCOUNT_CONTRACT_DOES_NOT_EXIST'
console.log(expected ? 'PASS  unknown account contract refused (404 ACCOUNT_CONTRACT_DOES_NOT_EXIST)' : `FAIL  expected 404 ACCOUNT_CONTRACT_DOES_NOT_EXIST, got ${missing.status} ${missing.ok ? '' : missing.reasonCode}`)
if (!expected) failed++
process.exit(failed ? 1 : 0)
