/**
 * Calls the Mastercard Processing SANDBOX with the configured keys: orders a virtual card (client, account contract,
 * card contract, card details), blocks and unblocks it, and checks the documented "not found" case. Prints results
 * only, never key material or card numbers.
 *
 *   node --import ./tests/helpers/ts-resolve.mjs --env-file=.env.mastercard.local scripts/mastercard-sandbox-check.ts
 */
import { mastercardRequest, sandboxConfig } from '../src/lib/mastercard/client'
import { getEncryptedCardDetails, getEncryptedPin, getPinPublicKey, issueSettings, orderCard, orderPhysicalCard, setCardStatus, setPin } from '../src/lib/mastercard/core'
import { deviceKey, encryptNewPin, readCardDetails, readPin } from '../src/lib/card-crypto'
import { updateStipBalance } from '../src/lib/mastercard/debit'

const cfg = sandboxConfig()
if (!cfg.ok) { console.error(`Not configured: ${cfg.reason}`); process.exit(2) }
const settings = issueSettings()
if (!settings.ok) { console.error(`Not configured: ${settings.reason}`); process.exit(2) }
let failed = 0
const step = async (name: string, run: () => Promise<string | void>) => {
  try { const note = await run(); console.log(`PASS  ${name}${note ? ` (${note})` : ''}`) } catch (e) { failed++; console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : 'error'}`) }
}
if (cfg.config.services.core) {
  let cardContractId = 0
  await step('order a virtual card (client, account contract, card contract)', async () => {
    const card = await orderCard(cfg.config, settings.settings, { cardReference: `CARD-CHECK-${Date.now()}`, customerId: 'CHECK1', holderName: 'Test Cardholder', accountNumber: '1000000001' })
    cardContractId = card.cardContractId
    return `card contract ${card.cardContractId}, ending ${card.last4}, expires ${card.expiry}`
  })
  if (cardContractId) {
    await step('block the card', () => setCardStatus(cfg.config, cardContractId, 'blocked', 'Sandbox check'))
    await step('unblock the card', () => setCardStatus(cfg.config, cardContractId, 'active', 'Sandbox check'))
  }
  // Cardholder services on the documented sandbox card 70001 (expiry 3004). Values are decrypted here only to check
  // that the formats are read correctly; they are never printed.
  await step('card details encrypted to a device key, read on the device', async () => {
    const key = await deviceKey()
    const d = readCardDetails(key, await getEncryptedCardDetails(cfg.config, 70001, key.publicKeyHex, '3004'))
    return `card number of ${d.pan.length} digits, CVC2 of ${d.cvc.length} digits`
  })
  await step('set the PIN (ISO 9564 format 1 to the PIN key)', async () => {
    const k = await getPinPublicKey(cfg.config)
    await setPin(cfg.config, 70001, { keyIndex: k.keyIndex, newPinBlock: await encryptNewPin('4205', k.publicRsaKey), cardExpiryDate: '3004' })
  })
  await step('show the PIN, read on the device', async () => {
    const key = await deviceKey()
    const pin = readPin(key, await getEncryptedPin(cfg.config, 70001, key.publicKeyHex, '3004'))
    return `PIN of ${pin.length} digits`
  })
  await step('order a physical card', async () => { const r = await orderPhysicalCard(cfg.config, 70001, `CARD-CHECK-${Date.now()}`); return `new expiry ${r.newCardExpiryDate ?? 'not given'}` })
  await step('unknown card contract is refused (CARD_CONTRACT_DOES_NOT_EXIST)', async () => {
    const r = await mastercardRequest(cfg.config, 'core', { method: 'GET', path: '/cards/10001' })
    if (r.ok || r.reasonCode !== 'CARD_CONTRACT_DOES_NOT_EXIST') throw new Error(r.ok ? 'it was accepted' : `${r.status} ${r.reasonCode}`)
  })
} else console.log('SKIP  Core is not configured.')
if (cfg.config.services.debit) {
  await step('STIP balance update (Debit)', async () => { const r = await updateStipBalance(cfg.config, { accountContractId: 60001, balanceNgwee: 100_111 }); if (!r.ok) throw new Error(`${r.status} ${r.reasonCode}`) })
} else console.log('SKIP  Debit is not configured (this download has no Debit client encryption certificate).')
process.exit(failed ? 1 : 0)
