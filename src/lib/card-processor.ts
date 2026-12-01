/**
 * Card issuing is done by a licensed card processor / scheme sponsor, never by this app.
 * This is the single place a processor plugs in. Until a partner is signed and CARD_PROCESSOR is set,
 * no adapter exists and staff issue cards by hand from the partner's portal (last 4 digits + expiry in /admin).
 * Full card numbers, CVV and PINs must never be stored here.
 */
export type CardNetwork = 'visa' | 'mastercard'
export const cardNetworks: { label: string; value: CardNetwork }[] = [{ label: 'Visa', value: 'visa' }, { label: 'Mastercard', value: 'mastercard' }]

export type IssuedCard = { processorRef: string; last4: string; expiry: string }
export interface CardProcessor {
  name: string
  issue(input: { reference: string; network: CardNetwork; holderName: string; accountNumber: string }): Promise<IssuedCard>
  setStatus(processorRef: string, status: 'active' | 'blocked' | 'cancelled'): Promise<void>
}

const adapters: Record<string, CardProcessor> = {} // register a partner adapter here once a contract is signed
export function getCardProcessor(): CardProcessor | null {
  const name = (process.env.CARD_PROCESSOR ?? '').trim().toLowerCase()
  return name ? adapters[name] ?? null : null
}
export const cardProgramme = () => ({ connected: getCardProcessor() !== null })
