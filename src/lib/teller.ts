import { randomUUID } from 'node:crypto'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { writeJournal } from './gl'
import { inLedgerTransaction, payoutsPaused, postTellerEntry, requireBankingLive } from './ledger'
import { requireOutflowAllowed } from './compliance'

/**
 * Branch and teller cash. Every step runs under the ledger lock in one database transaction, so a drawer's expected
 * cash and the general ledger (cash in teller drawers, 1011) always move together:
 * - a teller opens a drawer for their shift (one open drawer per teller);
 * - floats from and to the vault (1010 <-> 1011) are requested by the teller and approved by a second person;
 * - counter cash deposits and withdrawals for customers post against 1011, at once below TELLER_APPROVAL_ZMW and after
 *   a second person approves at or above it. Withdrawals respect payouts paused, the customer's KYC limits and open
 *   compliance checks, their available balance, and the cash in the drawer;
 * - closing records the teller's count; a second person approves it, the counted cash goes back to the vault and any
 *   difference to teller cash differences (1965), leaving the drawer (and 1011 for it) at zero.
 */

export type Staff = { id: number | string; role?: string | null; branch?: string | null }
export type TellerKind = 'float-in' | 'float-out' | 'cash-deposit' | 'cash-withdrawal'

export const tellerApprovalThreshold = () => { const n = Number(process.env.TELLER_APPROVAL_ZMW); return Math.round((Number.isFinite(n) && n > 0 ? n : 20_000) * 100) }
const MAX_AMOUNT = 100_000_000 // K1,000,000 in one movement
const isTeller = (s: Staff) => s.role === 'teller' || s.role === 'super-admin'
const isSupervisor = (s: Staff) => s.role === 'operations' || s.role === 'super-admin' || s.role === 'branch-admin'
const sameBranch = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()
/** Operations and super admins supervise every branch; a branch admin only drawers at the branch they are assigned to. */
function superviseDrawer(s: Staff, drawer: { branch?: string | null }) {
  if (s.role === 'branch-admin' && !sameBranch(s.branch, drawer.branch)) throw new APIError('This drawer is at another branch. Only its own branch admin or operations can approve it.', 403)
}
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))
const ref = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`

async function openDrawerOf(payload: Payload, req: Partial<PayloadRequest>, tellerId: number | string) {
  return (await payload.find({ collection: 'teller-drawers', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { and: [{ teller: { equals: tellerId } }, { status: { in: ['open', 'closing'] } }] } })).docs[0]
}

/** Open a drawer for the teller's shift. Refused while they still have one open or closing. */
export async function openDrawer(payload: Payload, staff: Staff, input: { branch: string }) {
  requireBankingLive()
  if (!isTeller(staff)) throw new APIError('Only tellers open a cash drawer.', 403)
  // A teller assigned to a branch always opens drawers there, so that branch's admin supervises them.
  const branch = (staff.branch?.trim() || input.branch.trim()).slice(0, 80)
  if (branch.length < 2) throw new APIError('Enter the branch.', 400)
  return inLedgerTransaction(payload, undefined, async req => {
    if (await openDrawerOf(payload, req, staff.id)) throw new APIError('You already have a drawer open. Close it first.', 409)
    return payload.create({ collection: 'teller-drawers', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { reference: ref('DRW'), teller: staff.id as number, branch, status: 'open', expectedCash: 0, openedAt: new Date().toISOString() } })
  })
}

/** Apply a teller movement to the ledger and the drawer. Call only inside a ledger transaction. */
async function postMovement(payload: Payload, req: Partial<PayloadRequest>, tx: { id: number | string; reference: string; kind: TellerKind; amount: number; drawer: unknown; account?: unknown; teller: unknown }) {
  const drawer = await payload.findByID({ collection: 'teller-drawers', id: idOf(tx.drawer), req: req as PayloadRequest, depth: 0, overrideAccess: true })
  if (drawer.status !== 'open') throw new APIError('This drawer is not open.', 409)
  const cash = drawer.expectedCash ?? 0
  let next = cash, ledgerReference: string
  if (tx.kind === 'float-in' || tx.kind === 'float-out') {
    const into = tx.kind === 'float-in'
    if (!into && tx.amount > cash) throw new APIError('The drawer does not hold that much cash.', 409)
    ledgerReference = `TLR-${tx.reference}`
    await writeJournal(payload, req, { reference: ledgerReference, groupId: randomUUID(), source: `teller-${tx.kind}`, narrative: `${into ? 'Float from the vault to' : 'Cash back to the vault from'} drawer ${drawer.reference} (${tx.reference})`,
      lines: into ? [{ code: '1011', side: 'debit', amount: tx.amount }, { code: '1010', side: 'credit', amount: tx.amount }] : [{ code: '1010', side: 'debit', amount: tx.amount }, { code: '1011', side: 'credit', amount: tx.amount }] })
    next = into ? cash + tx.amount : cash - tx.amount
  } else {
    const deposit = tx.kind === 'cash-deposit'
    if (!deposit) {
      if (payoutsPaused()) throw new APIError('Payouts are paused for maintenance. Please try again later.', 503)
      if (tx.amount > cash) throw new APIError('The drawer does not hold enough cash for this withdrawal.', 409)
      const account = await payload.findByID({ collection: 'accounts', id: idOf(tx.account), req: req as PayloadRequest, depth: 0, overrideAccess: true })
      await requireOutflowAllowed(payload, req, idOf(account.owner), tx.amount)
    }
    const entry = await postTellerEntry(payload, req, { kind: deposit ? 'deposit' : 'withdrawal', accountId: idOf(tx.account), amount: tx.amount, reference: `TLR-${tx.reference}`, narrative: `${deposit ? 'Cash deposit' : 'Cash withdrawal'} at ${drawer.branch} (${tx.reference})` })
    ledgerReference = entry.reference
    next = deposit ? cash + tx.amount : cash - tx.amount
  }
  await payload.update({ collection: 'teller-drawers', id: drawer.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { expectedCash: next } })
  return ledgerReference
}

/**
 * Record a movement through the teller's open drawer. Vault floats always wait for a second person; customer cash at
 * or above the approval threshold waits too; anything else posts at once.
 */
export async function recordTellerTransaction(payload: Payload, staff: Staff, input: { kind: TellerKind; amount: number; accountNumber?: string; identityChecked?: string; note?: string }) {
  requireBankingLive()
  if (!isTeller(staff)) throw new APIError('Only tellers record counter cash.', 403)
  if (!['float-in', 'float-out', 'cash-deposit', 'cash-withdrawal'].includes(input.kind)) throw new APIError('Choose what this is.', 400)
  if (!Number.isSafeInteger(input.amount) || input.amount < 100 || input.amount > MAX_AMOUNT) throw new APIError('Enter a valid amount.', 400)
  const customer = input.kind === 'cash-deposit' || input.kind === 'cash-withdrawal'
  if (input.kind === 'cash-withdrawal' && !['nrc', 'passport', 'driving-licence'].includes(String(input.identityChecked))) throw new APIError('Check the customer\'s identity document before paying out cash.', 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const drawer = await openDrawerOf(payload, req, staff.id)
    if (!drawer || drawer.status !== 'open') throw new APIError('Open your cash drawer first.', 409)
    let accountId: number | string | undefined
    if (customer) {
      const account = (await payload.find({ collection: 'accounts', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { accountNumber: { equals: String(input.accountNumber ?? '').replace(/\s/g, '') } } })).docs[0]
      if (!account) throw new APIError('No account with this number.', 404)
      accountId = account.id
    }
    const needsApproval = !customer || input.amount >= tellerApprovalThreshold()
    const reference = ref('TT')
    const tx = await payload.create({ collection: 'teller-transactions', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: {
      reference, drawer: drawer.id, teller: staff.id as number, kind: input.kind, amount: input.amount, account: accountId as number | undefined,
      identityChecked: input.kind === 'cash-withdrawal' ? input.identityChecked as 'nrc' : undefined, status: needsApproval ? 'pending-approval' : 'posted', note: input.note?.slice(0, 300),
    } })
    if (!needsApproval) {
      const ledgerReference = await postMovement(payload, req, { ...tx, reference, kind: input.kind })
      return payload.update({ collection: 'teller-transactions', id: tx.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { ledgerReference } })
    }
    return tx
  })
}

/** A second person (operations, a super admin, or the drawer's branch admin; not the teller) approves or rejects a waiting movement, once. */
export async function decideTellerTransaction(payload: Payload, staff: Staff, input: { id: number | string; decision: 'approve' | 'reject'; note?: string }) {
  requireBankingLive()
  if (!isSupervisor(staff)) throw new APIError('Only operations staff or the branch admin approve cash movements.', 403)
  return inLedgerTransaction(payload, undefined, async req => {
    const tx = await payload.findByID({ collection: 'teller-transactions', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (tx.status !== 'pending-approval') throw new APIError('This movement has already been decided.', 409)
    superviseDrawer(staff, await payload.findByID({ collection: 'teller-drawers', id: idOf(tx.drawer), req: req as PayloadRequest, depth: 0, overrideAccess: true }))
    if (String(idOf(tx.teller)) === String(staff.id)) throw new APIError('A different person must approve this. You recorded it.', 403)
    const decided = { decidedBy: staff.id as number, decidedAt: new Date().toISOString(), note: (input.note ?? tx.note ?? '').slice(0, 300) || undefined }
    if (input.decision === 'reject') return payload.update({ collection: 'teller-transactions', id: tx.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { ...decided, status: 'rejected' } })
    const ledgerReference = await postMovement(payload, req, { ...tx, kind: tx.kind as TellerKind })
    return payload.update({ collection: 'teller-transactions', id: tx.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { ...decided, status: 'posted', ledgerReference } })
  })
}

/** The teller records their count. The drawer stops taking movements until a second person approves or rejects the count. */
export async function requestDrawerClose(payload: Payload, staff: Staff, input: { countedCash: number }) {
  requireBankingLive()
  if (!isTeller(staff)) throw new APIError('Only tellers close a cash drawer.', 403)
  if (!Number.isSafeInteger(input.countedCash) || input.countedCash < 0 || input.countedCash > MAX_AMOUNT * 10) throw new APIError('Enter the cash you counted.', 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const drawer = await openDrawerOf(payload, req, staff.id)
    if (!drawer || drawer.status !== 'open') throw new APIError('You have no open drawer.', 409)
    const waiting = await payload.count({ collection: 'teller-transactions', req: req as PayloadRequest, overrideAccess: true, where: { and: [{ drawer: { equals: drawer.id } }, { status: { equals: 'pending-approval' } }] } })
    if (waiting.totalDocs) throw new APIError('Some movements on this drawer are waiting for approval. Have them decided first.', 409)
    return payload.update({ collection: 'teller-drawers', id: drawer.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { status: 'closing', countedCash: input.countedCash, difference: input.countedCash - (drawer.expectedCash ?? 0), closeRequestedAt: new Date().toISOString() } })
  })
}

/**
 * A second person approves the closing count: the counted cash returns to the vault and any difference is booked to
 * teller cash differences (1965), so the drawer and its share of 1011 end at zero. Rejecting reopens the drawer for a
 * recount.
 */
export async function decideDrawerClose(payload: Payload, staff: Staff, input: { drawerId: number | string; decision: 'approve' | 'reject'; note?: string }) {
  requireBankingLive()
  if (!isSupervisor(staff)) throw new APIError('Only operations staff or the branch admin approve a drawer count.', 403)
  return inLedgerTransaction(payload, undefined, async req => {
    const drawer = await payload.findByID({ collection: 'teller-drawers', id: input.drawerId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (drawer.status !== 'closing') throw new APIError('This drawer is not waiting for its count to be approved.', 409)
    superviseDrawer(staff, drawer)
    if (String(idOf(drawer.teller)) === String(staff.id)) throw new APIError('A different person must approve this count. It is your drawer.', 403)
    if (input.decision === 'reject') return payload.update({ collection: 'teller-drawers', id: drawer.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { status: 'open', countedCash: null, difference: null, closeRequestedAt: null, note: input.note?.slice(0, 300) } })
    const expected = drawer.expectedCash ?? 0, counted = drawer.countedCash ?? 0, difference = counted - expected
    if (difference !== 0 && String(input.note ?? '').trim().length < 10) throw new APIError('The count does not balance: record what was checked (at least 10 characters) before approving.', 400)
    const lines: { code: '1010' | '1011' | '1965'; side: 'debit' | 'credit'; amount: number }[] = []
    if (counted > 0) lines.push({ code: '1010', side: 'debit', amount: counted })
    if (difference < 0) lines.push({ code: '1965', side: 'debit', amount: -difference })
    if (expected > 0) lines.push({ code: '1011', side: 'credit', amount: expected })
    if (difference > 0) lines.push({ code: '1965', side: 'credit', amount: difference })
    if (lines.length) await writeJournal(payload, req, { reference: `TLR-CLOSE-${drawer.reference}`, groupId: randomUUID(), source: 'teller-close', narrative: `Drawer ${drawer.reference} closed: ${counted} ngwee back to the vault${difference ? `, ${difference < 0 ? 'shortage' : 'overage'} of ${Math.abs(difference)} ngwee` : ''}`, lines })
    return payload.update({ collection: 'teller-drawers', id: drawer.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { status: 'closed', expectedCash: 0, difference, closedAt: new Date().toISOString(), closedBy: staff.id as number, note: input.note?.slice(0, 300) } })
  })
}
