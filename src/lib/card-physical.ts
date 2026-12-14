import { sql } from '@payloadcms/db-sqlite'
import type { Payload } from 'payload'

type Run = { drizzle: { run: (q: unknown) => Promise<{ rowsAffected?: number; changes?: number }> } }

/**
 * Claim the physical card order of a card: one conditional UPDATE, so two requests (or two server instances) can never
 * both order a plastic. Returns false when the card is already ordered. A version row follows for the audit history.
 */
export async function claimPhysicalOrder(payload: Payload, cardId: number): Promise<boolean> {
  const at = new Date().toISOString()
  const res = await (payload.db as unknown as Run).drizzle.run(sql`UPDATE cards SET physical_ordered_at = ${at} WHERE id = ${cardId} AND physical_ordered_at IS NULL`)
  if ((res.rowsAffected ?? res.changes ?? 0) !== 1) return false
  await payload.update({ collection: 'cards', id: cardId, overrideAccess: true, depth: 0, data: { physicalOrderedAt: at } })
  return true
}

/** Give the claim back when the processor refused the order, so the customer can try again. */
export async function releasePhysicalOrder(payload: Payload, cardId: number) {
  await payload.update({ collection: 'cards', id: cardId, overrideAccess: true, depth: 0, data: { physicalOrderedAt: null } })
}
