/**
 * Account restrictions: a legal or compliance hold on an account, short of closing it.
 * - no-debits: nothing may leave the account (payments, transfers, withdrawals, card payments, Cash Send, fees).
 * - no-credits: nothing may arrive (deposits, transfers in). Incoming bank and mobile money credits go to suspense.
 * - no-movement: both.
 * Each restriction is requested by one staff member and approved by another; lifting it needs two people as well.
 * Staff corrections (reversals and adjustments) still post, so an error can be put right while an account is held.
 */
import type { Payload, PayloadRequest } from 'payload'

export const restrictionKinds = ['no-debits', 'no-credits', 'no-movement'] as const
export type RestrictionKind = (typeof restrictionKinds)[number]
export type Restrictions = { noDebits: boolean; noCredits: boolean }

/** Posting types that stay allowed under a restriction: staff corrections only. */
const correctionTypes = new Set(['reversal', 'adjustment'])

export const combine = (kinds: readonly string[]): Restrictions => ({
  noDebits: kinds.some(k => k === 'no-debits' || k === 'no-movement'),
  noCredits: kinds.some(k => k === 'no-credits' || k === 'no-movement'),
})

/**
 * The message to refuse a posting with, or null when it may go ahead. A card capture that spends its own earlier
 * authorisation still completes: the bank committed those funds to the card scheme before the hold, and the
 * authorisation already reserved them. New card authorisations are refused (no new reservation can be made).
 */
export function restrictionRefusal(r: Restrictions, direction: 'credit' | 'debit', type: string, capturesOwnHold = false): string | null {
  if (correctionTypes.has(type)) return null
  if (type === 'card-purchase' && capturesOwnHold) return null
  if (direction === 'debit' && r.noDebits) return 'Payments out of this account are restricted. Please contact us.'
  if (direction === 'credit' && r.noCredits) return 'This account cannot receive money right now.'
  return null
}

/** The restrictions in force on an account (approved, or approved with a lift still waiting for its second approval). */
export async function accountRestrictions(payload: Payload, req: Partial<PayloadRequest> | undefined, accountId: number | string): Promise<Restrictions> {
  const res = await payload.find({ collection: 'account-restrictions', req: req as PayloadRequest, depth: 0, limit: 20, pagination: false, overrideAccess: true, select: { kind: true }, where: { and: [{ account: { equals: accountId } }, { status: { in: ['active', 'lift-proposed'] } }] } })
  return combine(res.docs.map(d => String(d.kind)))
}
