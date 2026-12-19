import type { Payload, Where } from 'payload'
import { trialBalance } from './gl'
import type { OpsInput } from './operations-report'

/** Roles that see the operations dashboard: management, finance, treasury, compliance, operations and audit. */
export const OPS_REPORT_ROLES = ['super-admin', 'operations', 'finance', 'treasury', 'compliance', 'audit'] as const
/** Most records of one kind read for one period; a longer period must be split. */
export const OPS_MAX_ROWS = 100_000

/** Everything the dashboard needs for [start, end). Server reads; callers check the role. */
export async function loadOperations(payload: Payload, start: Date, end: Date): Promise<{ input: OpsInput; truncated: boolean }> {
  const inRange: Where = { and: [{ createdAt: { greater_than_equal: start.toISOString() } }, { createdAt: { less_than: end.toISOString() } }] }
  const all = async <T>(collection: string, where: Where | undefined, select: Record<string, true>) => {
    const r = await payload.find({ collection: collection as never, depth: 0, limit: OPS_MAX_ROWS + 1, pagination: false, overrideAccess: true, ...(where ? { where } : {}), select: select as never })
    return { docs: r.docs.slice(0, OPS_MAX_ROWS) as unknown as T[], over: r.docs.length > OPS_MAX_ROWS }
  }
  const [users, accounts, transactions, loans, riskFlags, cards, bills, wd, atm, gateway, journals] = await Promise.all([
    all<OpsInput['users'][number]>('users', inRange, { createdAt: true, jurisdiction: true }),
    all<OpsInput['accounts'][number]>('accounts', undefined, { status: true, currency: true, balance: true, createdAt: true }),
    all<OpsInput['transactions'][number]>('transactions', inRange, { type: true, direction: true, amount: true, createdAt: true, account: true }),
    all<OpsInput['loans'][number]>('loan-applications', inRange, { status: true, amount: true, outstanding: true, disbursedAt: true, createdAt: true }),
    all<OpsInput['riskFlags'][number]>('risk-flags', inRange, { status: true, score: true, createdAt: true }),
    all<{ createdAt: string }>('card-transactions', { and: [...(inRange.and as Where[]), { status: { equals: 'declined' } }] }, { createdAt: true }),
    all<{ createdAt: string }>('bill-payments', { and: [...(inRange.and as Where[]), { status: { equals: 'failed' } }] }, { createdAt: true }),
    all<{ createdAt: string }>('withdrawal-requests', { and: [...(inRange.and as Where[]), { status: { equals: 'rejected' } }] }, { createdAt: true }),
    all<{ createdAt: string }>('atm-transactions', { and: [...(inRange.and as Where[]), { status: { equals: 'declined' } }] }, { createdAt: true }),
    all<OpsInput['gateway'][number]>('gateway-messages', inRange, { status: true, kind: true, amount: true, createdAt: true }),
    all<OpsInput['journals'][number]>('journal-entries', inRange, { currency: true, createdAt: true, lines: true }),
  ])
  const failures: OpsInput['failures'] = [
    ...cards.docs.map(d => ({ kind: 'card-declined' as const, createdAt: d.createdAt })),
    ...bills.docs.map(d => ({ kind: 'bill-failed' as const, createdAt: d.createdAt })),
    ...wd.docs.map(d => ({ kind: 'withdrawal-rejected' as const, createdAt: d.createdAt })),
    ...atm.docs.map(d => ({ kind: 'atm-declined' as const, createdAt: d.createdAt })),
    ...gateway.docs.filter(g => g.status === 'unmatched').map(d => ({ kind: 'gateway-unmatched' as const, createdAt: d.createdAt })),
    ...gateway.docs.filter(g => g.status === 'returned').map(d => ({ kind: 'gateway-returned' as const, createdAt: d.createdAt })),
  ]
  const glBalances: OpsInput['glBalances'] = {}
  for (const c of ['ZMW', 'ZAR'] as const) glBalances[c] = Object.fromEntries((await trialBalance(payload, undefined, c)).rows.map(r => [r.code, r.balance]))
  const truncated = [users, transactions, loans, riskFlags, cards, bills, wd, atm, gateway, journals].some(x => x.over)
  return { input: { users: users.docs, accounts: accounts.docs, transactions: transactions.docs, loans: loans.docs, riskFlags: riskFlags.docs, failures, gateway: gateway.docs, journals: journals.docs, glBalances }, truncated }
}
