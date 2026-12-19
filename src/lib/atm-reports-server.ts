import 'server-only'
import type { Payload } from 'payload'
import type { StaffRole } from '@/collections/banking-access'
import type { RepTerminal, RepTx } from './atm-reports'

/** Roles that see the global ATM reports and may export them. */
export const ATM_REPORT_ROLES: readonly StaffRole[] = ['super-admin', 'operations', 'finance', 'treasury', 'compliance', 'audit']
/** Most transactions one report reads; a longer period must be split (the page says so). */
export const ATM_REPORT_MAX_ROWS = 50_000

/** Machines (not retired) and the ATM transactions created in [start, end). Server reads; callers check the role. */
export async function loadAtmReport(payload: Payload, start: Date, end: Date) {
  const terminals = (await payload.find({ collection: 'atms', depth: 0, limit: 2000, pagination: false, overrideAccess: true, where: { status: { not_equals: 'retired' } } })).docs as unknown as RepTerminal[]
  const res = await payload.find({ collection: 'atm-transactions', depth: 0, limit: ATM_REPORT_MAX_ROWS + 1, pagination: false, overrideAccess: true, sort: 'createdAt',
    select: { terminal: true, reference: true, type: true, status: true, amount: true, createdAt: true, cashCurrency: true, cashAmount: true, fees: true, quote: true, account: true },
    where: { and: [{ createdAt: { greater_than_equal: start.toISOString() } }, { createdAt: { less_than: end.toISOString() } }] } })
  const truncated = res.docs.length > ATM_REPORT_MAX_ROWS
  const txs = res.docs.slice(0, ATM_REPORT_MAX_ROWS) as unknown as (RepTx & { account?: number | string | { id: number | string } | null })[]
  return { terminals, txs, truncated }
}
