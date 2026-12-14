/**
 * STIP (Stand-In Processing) balances for Mastercard Processing Debit.
 *
 * When Manshya cannot answer an authorisation, Mastercard Processing approves or declines it against the account's
 * STIP balance. This job sends, for every account with a Mastercard card at the processor, the balance the customer can
 * spend now (balance minus active holds, never below zero, zero when the account is not active). It only reads the
 * ledger: no posting, hold or balance in Manshya changes. It runs with the scheduler (every 15 minutes) and from
 * /banking-jobs/sync-stip, and does nothing until Mastercard Processing Debit keys are configured.
 */
import type { Payload } from 'payload'
import { sandboxConfig } from './mastercard/client'
import { parseProcessorRef } from './mastercard/core'
import { updateStipBalance } from './mastercard/debit'
import { availableBalance } from './ledger'

/** What to send as STIP balance for an account: spendable now, never negative, nothing for an account that is not active. */
export const stipBalance = (accountStatus: string | null | undefined, available: number) => (accountStatus === 'active' && Number.isSafeInteger(available) && available > 0 ? available : 0)

/** One account contract per Manshya account: the first Mastercard Processing reference found on its cards. */
export function stipTargets(cards: { account: unknown; processorRef?: string | null }[]) {
  const targets = new Map<number | string, number>()
  for (const card of cards) {
    const ids = parseProcessorRef(card.processorRef)
    const account = typeof card.account === 'object' && card.account !== null ? (card.account as { id: number | string }).id : card.account as number | string
    if (ids && account !== undefined && account !== null && !targets.has(account)) targets.set(account, ids.accountContractId)
  }
  return targets
}

export async function syncStipBalances(payload: Payload): Promise<{ sent: number; failed: number; skipped?: string }> {
  const cfg = sandboxConfig()
  if (!cfg.ok || !cfg.config.services.debit) return { sent: 0, failed: 0, skipped: 'Mastercard Processing Debit is not configured.' }
  const cards = await payload.find({ collection: 'cards', overrideAccess: true, depth: 0, limit: 1000, pagination: false, where: { and: [{ processorRef: { like: 'mpc:' } }, { status: { in: ['issued', 'active', 'blocked'] } }] } })
  const currency = (process.env.MASTERCARD_CURRENCY ?? 'ZMW').trim().toUpperCase()
  let sent = 0, failed = 0
  for (const [accountId, accountContractId] of stipTargets(cards.docs)) {
    try {
      const account = await payload.findByID({ collection: 'accounts', id: accountId, depth: 0, overrideAccess: true })
      const balanceNgwee = stipBalance(account.status, await availableBalance(payload, undefined, accountId))
      const r = await updateStipBalance(cfg.config, { accountContractId, balanceNgwee, currency, referenceDate: new Date() })
      if (r.ok) sent++
      else { failed++; console.error('STIP balance not accepted', accountContractId, r.status, r.reasonCode) }
    } catch (error) { failed++; console.error('STIP balance failed', accountContractId, error instanceof Error ? error.message : 'error') }
  }
  return { sent, failed }
}
