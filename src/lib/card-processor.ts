/**
 * Card issuing is done by a licensed card processor / scheme sponsor, never by this app.
 * This is the single place a processor plugs in. Until CARD_PROCESSOR names an adapter that is available, staff issue
 * cards by hand from the partner's portal (last 4 digits + expiry in /admin).
 * Full card numbers, CVV and PINs must never be stored here.
 *
 * Adapters:
 *   mastercard-processing-sandbox   Mastercard Processing Core SANDBOX (mock responses, no real cards). Refused when
 *                                   NODE_ENV is production. Live issuing needs a signed Mastercard Processing contract,
 *                                   production keys and onboarding product codes, as a separate reviewed adapter.
 */
import { sandboxConfig } from './mastercard/client'
import { activateCard, issueSettings, orderCard, parseProcessorRef, processorRefFor, setCardStatus, type CardStatus } from './mastercard/core'

export type CardNetwork = 'visa' | 'mastercard'
export const cardNetworks: { label: string; value: CardNetwork }[] = [{ label: 'Visa', value: 'visa' }, { label: 'Mastercard', value: 'mastercard' }]

export type IssuedCard = { processorRef: string; last4: string; expiry: string }
export type IssueInput = {
  reference: string
  network: CardNetwork
  holderName: string
  accountNumber: string
  ownerId: string | number
  /** Processor references of the customer's other cards: on the same account, and on any of their accounts. */
  related: { sameAccount: string[]; sameOwner: string[] }
}
export interface CardProcessor {
  name: string
  networks: CardNetwork[]
  issue(input: IssueInput): Promise<IssuedCard>
  /** Mirror a status change at the processor. from is the card's current status. */
  setStatus(processorRef: string, to: 'active' | 'blocked' | 'lost' | 'cancelled', from: string): Promise<void>
}

/** Mastercard Processing Core, sandbox. Available only when its keys and product codes are configured. */
function mastercardSandbox(): CardProcessor | null {
  const cfg = sandboxConfig()
  if (!cfg.ok || !cfg.config.services.core) return null
  const settings = issueSettings()
  if (!settings.ok) return null
  const config = cfg.config
  const firstParsed = (refs: string[]) => refs.map(parseProcessorRef).find(Boolean) ?? null
  return {
    name: 'mastercard-processing-sandbox',
    networks: ['mastercard'],
    async issue(input) {
      const sameAccount = firstParsed(input.related.sameAccount), sameOwner = firstParsed(input.related.sameOwner)
      const issued = await orderCard(config, settings.settings, {
        cardReference: input.reference, customerId: input.ownerId, holderName: input.holderName, accountNumber: input.accountNumber,
        existingClientId: sameAccount?.clientId ?? sameOwner?.clientId ?? null, existingAccountContractId: sameAccount?.accountContractId ?? null,
      })
      return { processorRef: processorRefFor(issued, input.reference), last4: issued.last4, expiry: issued.expiry }
    },
    async setStatus(processorRef, to, from) {
      const ids = parseProcessorRef(processorRef)
      if (!ids) throw new Error('Not a Mastercard Processing card reference.')
      // A new virtual card is active at Mastercard Processing when created; a card that was locked or blocked is
      // activated (first use) or returned to the active status code.
      if (to === 'active' && from === 'issued') return activateCard(config, ids.cardContractId)
      return setCardStatus(config, ids.cardContractId, to as CardStatus, `Manshya: ${from} to ${to}`)
    },
  }
}

/** The adapter CARD_PROCESSOR names, or null. A fixed list: an unknown name never selects anything. */
export function getCardProcessor(): CardProcessor | null {
  switch ((process.env.CARD_PROCESSOR ?? '').trim().toLowerCase()) {
    case 'mastercard-processing-sandbox': return mastercardSandbox()
    default: return null
  }
}
export const cardProgramme = () => ({ connected: getCardProcessor() !== null })
