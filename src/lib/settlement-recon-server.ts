import { APIError, type Payload, type PayloadRequest, type Where } from 'payload'
import { inLedgerTransaction } from './ledger'
import {
  CARRIED_BASE, endOfLusakaDay, lusakaDay, matchStatement, naturalAmount, startOfLusakaDay, summarise,
  type LedgerItem, type ManualMatch, type MatchResult, type ReconAccount, type ReconSummary, type StatementLine,
} from './settlement-recon'

/** Reading the ledger for a reconciliation. Nothing here posts: reconciliations only read journals. */

export const RECON_REPORT_ROLES = ['super-admin', 'treasury', 'finance', 'audit', 'compliance', 'operations'] as const
export const RECON_ROLES = ['super-admin', 'treasury', 'finance'] as const
const MAX_JOURNALS = 100_000

export type ReconInput = { id?: number | string; account: ReconAccount; currency: string; periodFrom: string; periodTo: string; closing: number; lines: StatementLine[]; manual: ManualMatch[]; explanations: Record<string, string> }
export type ReconResult = MatchResult & { summary: ReconSummary; matchedJournalIds: string[]; computedAt: string }

type Req = Partial<PayloadRequest> | undefined
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))

async function findAll<T>(payload: Payload, req: Req, collection: string, where: Where, select?: Record<string, true>): Promise<T[]> {
  const out: T[] = []
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: collection as never, req: req as PayloadRequest, depth: 0, limit: 500, page, overrideAccess: true, where, ...(select ? { select: select as never } : {}) })
    out.push(...(res.docs as T[]))
    if (out.length > MAX_JOURNALS) throw new APIError('Too many journals on this account for one reconciliation. Use a shorter statement period.', 413)
    if (!res.hasNextPage) return out
  }
}

type J = { id: number | string; reference: string; groupId?: string | null; narrative?: string | null; createdAt: string; transaction?: number | string | null; lines?: { code: string; debit?: number | null; credit?: number | null }[] }

/** The account's balance in our books (natural side) at the end of a Lusaka day. */
export async function ledgerClosing(payload: Payload, req: Req, account: ReconAccount, currency: string, day: string) {
  const js = await findAll<J>(payload, req, 'journal-entries', { and: [{ 'lines.code': { equals: account } }, { currency: { equals: currency } }, { createdAt: { less_than_equal: endOfLusakaDay(day).toISOString() } }] }, { lines: true })
  return js.reduce((a, j) => a + (j.lines ?? []).filter(l => l.code === account).reduce((b, l) => b + naturalAmount(account, l), 0), 0)
}

/** Journals already matched by an approved reconciliation of this account and currency. */
export async function reconciledJournalIds(payload: Payload, req: Req, account: ReconAccount, currency: string, exceptId?: number | string) {
  const where: Where = { and: [{ account: { equals: account } }, { currency: { equals: currency } }, { status: { equals: 'approved' } }, ...(exceptId !== undefined ? [{ id: { not_equals: exceptId } }] : [])] }
  const recs = await findAll<{ result?: { matchedJournalIds?: string[] } | null }>(payload, req, 'settlement-reconciliations', where, { result: true })
  return new Set(recs.flatMap(r => r.result?.matchedJournalIds ?? []).map(String))
}

/**
 * Ledger items on the account during the period, plus the items still outstanding on the previous approved
 * reconciliation (`carried`), none of them matched by an approved reconciliation. Each item carries keys a statement may quote: the journal and group references, the transaction's
 * reference, the payment provider's reference, and a treasury transfer's external reference.
 */
export async function ledgerItems(payload: Payload, req: Req, account: ReconAccount, currency: string, periodFrom: string, periodTo: string, exclude: Set<string>, carried: string[] = []): Promise<LedgerItem[]> {
  const select = { reference: true, groupId: true, narrative: true, createdAt: true, transaction: true, lines: true } as const
  const inPeriod = await findAll<J>(payload, req, 'journal-entries', { and: [
    { 'lines.code': { equals: account } }, { currency: { equals: currency } },
    { createdAt: { greater_than_equal: startOfLusakaDay(periodFrom).toISOString() } },
    { createdAt: { less_than_equal: endOfLusakaDay(periodTo).toISOString() } },
  ] }, select)
  const seen = new Set(inPeriod.map(j => String(j.id)))
  const older = carried.filter(id => !seen.has(String(id)))
  const js = older.length ? [...(await findAll<J>(payload, req, 'journal-entries', { id: { in: older } }, select)), ...inPeriod] : inPeriod
  const live = js.filter(j => !exclude.has(String(j.id)))
  const txIds = [...new Set(live.map(j => j.transaction).filter(v => v !== null && v !== undefined).map(v => String(idOf(v))))]
  const txRef = new Map<string, string>(), providerRef = new Map<string, string[]>()
  for (let i = 0; i < txIds.length; i += 200) {
    const ids = txIds.slice(i, i + 200)
    for (const t of await findAll<{ id: number | string; reference: string }>(payload, req, 'transactions', { id: { in: ids } }, { reference: true })) txRef.set(String(t.id), t.reference)
    for (const g of await findAll<{ transaction?: unknown; providerReference: string; reference: string }>(payload, req, 'gateway-messages', { transaction: { in: ids } }, { transaction: true, providerReference: true, reference: true })) {
      const k = String(idOf(g.transaction)); providerRef.set(k, [...(providerRef.get(k) ?? []), g.providerReference, g.reference])
    }
  }
  const tryRefs = [...new Set(live.map(j => /^treasury-(TRY-[A-F0-9]+)$/.exec(j.groupId ?? '')?.[1]).filter((v): v is string => !!v))]
  const external = new Map<string, string>()
  if (tryRefs.length) for (const t of await findAll<{ reference: string; externalReference?: string | null }>(payload, req, 'treasury-transfers', { reference: { in: tryRefs } }, { reference: true, externalReference: true })) if (t.externalReference) external.set(t.reference, t.externalReference)
  const items: LedgerItem[] = []
  for (const j of live) {
    const amount = (j.lines ?? []).filter(l => l.code === account).reduce((a, l) => a + naturalAmount(account, l), 0)
    if (!amount) continue
    const tx = j.transaction !== null && j.transaction !== undefined ? String(idOf(j.transaction)) : null
    const tryRef = /^treasury-(TRY-[A-F0-9]+)$/.exec(j.groupId ?? '')?.[1]
    const keys = [j.reference, j.groupId ?? '', tx ? txRef.get(tx) ?? '' : '', ...(tx ? providerRef.get(tx) ?? [] : []), tryRef ?? '', tryRef ? external.get(tryRef) ?? '' : ''].filter(k => k && k.length >= 3)
    items.push({ journalId: String(j.id), journalReference: j.reference, date: lusakaDay(j.createdAt), amount, narrative: j.narrative ?? '', keys: [...new Set(keys)] })
  }
  return items
}

/** The latest approved reconciliation of the account that ended before this period, whose outstanding items carry forward. */
export async function previousReconciliation(payload: Payload, req: Req, account: ReconAccount, currency: string, periodFrom: string) {
  const res = await payload.find({ collection: 'settlement-reconciliations', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, sort: '-periodTo',
    where: { and: [{ account: { equals: account } }, { currency: { equals: currency } }, { status: { equals: 'approved' } }, { periodTo: { less_than: periodFrom } }] } })
  return res.docs[0] as unknown as { reference: string; periodTo: string; result?: ReconResult | null } | undefined
}

/**
 * Matches a statement against the ledger now. The previous approved reconciliation's outstanding statement lines
 * (numbered C1, C2…) and ledger items are carried in. Throws a 400 with the matching problem (for example a bad manual match).
 */
export async function computeReconciliation(payload: Payload, req: Req, input: ReconInput): Promise<ReconResult & { carriedFrom: string | null }> {
  const exclude = await reconciledJournalIds(payload, req, input.account, input.currency, input.id)
  const prev = await previousReconciliation(payload, req, input.account, input.currency, input.periodFrom)
  const carriedLines: StatementLine[] = (prev?.result?.unmatchedLines ?? []).map((l, i) => ({ ...l, line: CARRIED_BASE + i + 1, description: `carried from ${prev!.reference}: ${l.description}`.slice(0, 140) }))
  const items = await ledgerItems(payload, req, input.account, input.currency, input.periodFrom, input.periodTo, exclude, (prev?.result?.unmatchedItems ?? []).map(i => i.journalId))
  const m = matchStatement([...input.lines, ...carriedLines], items, input.manual)
  if ('error' in m) throw new APIError(m.error, 400)
  const closing = await ledgerClosing(payload, req, input.account, input.currency, input.periodTo)
  const byRef = new Map(items.map(i => [i.journalReference, i.journalId]))
  return { ...m, summary: summarise(m, input.closing, closing, input.explanations), matchedJournalIds: m.matches.flatMap(x => x.journals.map(r => byRef.get(r)!)), computedAt: new Date().toISOString(), carriedFrom: prev?.reference ?? null }
}

type ReconDoc = { id: number | string; status: string; account: ReconAccount; currency: string; periodFrom: string; periodTo: string; closing: number; lines: StatementLine[]; manualMatches?: ManualMatch[] | null; explanations?: Record<string, string> | null; differenceNote?: string | null; preparedBy: unknown }

/**
 * Approves or rejects a reconciliation. Under the ledger lock, so two approvals cannot claim the same journal: the
 * record is re-read, the match is computed afresh, and approval needs every unmatched line and item explained, a note
 * for any unexplained difference, and no approved reconciliation of the same account and currency for this period or a later one (statements are
 * reconciled in date order, so outstanding items carry forward).
 */
export async function decideReconciliation(payload: Payload, req: Req, input: { id: number | string; decision: 'approved' | 'rejected'; decidedBy: number | string; note?: string | null }) {
  return inLedgerTransaction(payload, req, async request => {
    const r = request as PayloadRequest
    const doc = (await payload.findByID({ collection: 'settlement-reconciliations', id: input.id, req: r, depth: 0, overrideAccess: true })) as unknown as ReconDoc
    if (doc.status !== 'open') throw new APIError('This reconciliation has already been decided and cannot be changed.', 409)
    if (String(idOf(doc.preparedBy)) === String(input.decidedBy)) throw new APIError('A different staff member must approve this. You cannot approve your own reconciliation.', 403)
    const decided = { status: input.decision, decidedBy: input.decidedBy as number, decidedAt: new Date().toISOString(), decisionNote: input.note || null }
    const save = (data: Record<string, unknown>) => payload.update({ collection: 'settlement-reconciliations', id: doc.id, req: r, depth: 0, overrideAccess: true, context: { reconDecision: true }, data: data as never })
    if (input.decision === 'rejected') return save(decided)
    const overlap = await payload.count({ collection: 'settlement-reconciliations', req: r, overrideAccess: true, where: { and: [
      { account: { equals: doc.account } }, { currency: { equals: doc.currency } }, { status: { equals: 'approved' } },
      { periodTo: { greater_than_equal: doc.periodFrom } },
    ] } })
    if (overlap.totalDocs) throw new APIError('An approved reconciliation of this account already covers this period or a later one. Statements are reconciled in date order.', 409)
    const result = await computeReconciliation(payload, r, { id: doc.id, account: doc.account, currency: doc.currency, periodFrom: doc.periodFrom, periodTo: doc.periodTo, closing: doc.closing, lines: doc.lines, manual: doc.manualMatches ?? [], explanations: doc.explanations ?? {} })
    if (result.summary.unexplainedItems.length) throw new APIError(`Explain every unmatched line and ledger item before approval (${result.summary.unexplainedItems.length} left, e.g. ${result.summary.unexplainedItems.slice(0, 3).join(', ')}).`, 409)
    if (result.summary.unexplainedDifference !== 0 && String(doc.differenceNote ?? '').trim().length < 10) throw new APIError('There is an unexplained difference. The preparer must record what it is and how it will be cleared before approval.', 409)
    return save({ ...decided, result, balanced: result.summary.unexplainedDifference === 0 })
  })
}

export type ReconRow = { id: number | string; reference: string; account: ReconAccount; currency: string; counterparty: string; statementReference: string; periodFrom: string; periodTo: string; status: string; balanced?: boolean | null; result?: (ReconResult & { carriedFrom?: string | null }) | null; createdAt: string; decidedAt?: string | null; differenceNote?: string | null; decisionNote?: string | null; explanations?: Record<string, string> | null; opening?: number | null; closing?: number | null; preparedBy?: unknown; decidedBy?: unknown }

/** How many days after its last approved period end an account counts as overdue for reconciliation. */
export const reconOverdueDays = () => { const n = Number(process.env.RECON_OVERDUE_DAYS); return Number.isInteger(n) && n >= 1 && n <= 92 ? n : 7 }
export const RECON_PAIRS = [['1030', 'ZMW'], ['1030', 'ZAR'], ['1040', 'ZMW'], ['2400', 'ZMW']] as const

/** Per account: its balance in our books now, the last approved reconciliation, whether it is overdue, and open ones. */
export async function reconOverview(payload: Payload, today = lusakaDay(new Date())) {
  const overdueDays = reconOverdueDays()
  const accounts = await Promise.all(RECON_PAIRS.map(async ([account, currency]) => {
    const last = (await payload.find({ collection: 'settlement-reconciliations', depth: 0, limit: 1, overrideAccess: true, sort: '-periodTo', where: { and: [{ account: { equals: account } }, { currency: { equals: currency } }, { status: { equals: 'approved' } }] } })).docs[0] as unknown as ReconRow | undefined
    const open = (await payload.count({ collection: 'settlement-reconciliations', overrideAccess: true, where: { and: [{ account: { equals: account } }, { currency: { equals: currency } }, { status: { equals: 'open' } }] } })).totalDocs
    const daysSince = last ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last.periodTo}T00:00:00Z`)) / 86_400_000) : null
    return { account, currency, balance: await ledgerClosing(payload, undefined, account, currency, today), last: last ?? null, daysSince, overdue: daysSince === null || daysSince > overdueDays, open }
  }))
  const recent = (await payload.find({ collection: 'settlement-reconciliations', depth: 0, limit: 50, overrideAccess: true, sort: '-createdAt', select: { reference: true, account: true, currency: true, counterparty: true, statementReference: true, periodFrom: true, periodTo: true, status: true, balanced: true, createdAt: true, result: true } as never })).docs as unknown as ReconRow[]
  return { accounts, recent, overdueDays }
}

export async function findReconciliation(payload: Payload, reference: string) {
  if (!/^REC-[A-F0-9]{10}$/.test(reference)) return null
  return ((await payload.find({ collection: 'settlement-reconciliations', depth: 1, limit: 1, overrideAccess: true, where: { reference: { equals: reference } } })).docs[0] as unknown as ReconRow | undefined) ?? null
}
