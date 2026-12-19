import { getPayload, APIError, type Payload, type PayloadRequest } from 'payload'
import { cashSendDispensed, cashSendNotPaid, collectCashCode } from '@/lib/staff-money'
import config from '@payload-config'
import { randomUUID } from 'node:crypto'
import type { Atm, Account } from '@/payload-types'
import { atmHash, atmLimits, atmLimitsFor, cashOptions, chosenCashProblem, describeCash, noteStep, planCash, cassettesOf, notesIn, chosenNotesProblem, DENOMINATIONS, maxNotes, newSecret, noteCount, noteOptions, notesValue, planNotes, safeEqual, startOfLusakaDay, toNotes } from '@/lib/atm'
import { cashCodeMatches, isCashCodeFormat } from '@/lib/cash-code'
import { heldAmount, isBankingLive, maskName, postAdjustment, postAtmCashWithdrawal, reverseAtmCashWithdrawal, postDeposit, postTransfer, postWithdrawal, recordHeartbeat, requireBankingLive, cashAccountOfPosting, inLedgerTransaction } from '@/lib/ledger'
import { formatMoney, isValidAccountNumber, parseKwacha } from '@/lib/money'
import { rateLimit, readJsonObject } from '@/lib/request-security'
import { approvedCashRate, atmFeeFor, cashCurrencyAllowed, quoteAtmCash } from '@/lib/atm-fx'
import { currencyOf, formatLedgerAmount, isLedgerCurrency, LEDGER_CURRENCY_INFO, ledgerCurrencies, type LedgerCurrency } from '@/lib/currency'

/**
 * Host API for Manshya ATM terminals. Every call carries the terminal's key (Authorization: Bearer ...).
 * Customers never type a PIN or password at the machine: they approve the session in the Manshya app by scanning the screen QR code,
 * or they use a one-time cash code. All money moves through the same ledger as the app.
 */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
type Body = Record<string, unknown>
const ref = () => `ATM${Date.now().toString(36).toUpperCase()}${newSecret(3).toUpperCase()}`
// Kwacha notes the machine can pay out now (cassettes in service). Multi-currency payouts come with the withdrawal engine.
const cassettes = (a: Atm) => notesIn(cassettesOf(a), 'ZMW', true)

async function terminalFrom(request: Request, payload: Payload): Promise<Atm> {
  const auth = request.headers.get('authorization') ?? ''
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  const found = key.length >= 32 ? (await payload.find({ collection: 'atms', overrideAccess: true, depth: 0, limit: 1, where: { keyHash: { equals: atmHash(payload, 'key', key) } } })).docs[0] : undefined
  if (!found?.keyHash || !safeEqual(found.keyHash, atmHash(payload, 'key', key)) || found.status === 'retired') { rateLimit(request, 'atm-auth'); throw new APIError('This terminal is not recognised.', 401) }
  return found
}

async function sessionFrom(payload: Payload, atm: Atm, body: Body) {
  const token = typeof body.session === 'string' ? body.session : ''
  const row = token.length >= 32 ? (await payload.find({ collection: 'atm-sessions', overrideAccess: true, depth: 0, limit: 1, where: { and: [{ tokenHash: { equals: atmHash(payload, 'token', token) } }, { terminal: { equals: atm.id } }, { status: { equals: 'active' } }] } })).docs[0] : undefined
  if (!row || new Date(row.expiresAt) < new Date()) {
    if (row) await payload.update({ collection: 'atm-sessions', id: row.id, overrideAccess: true, depth: 0, data: { status: 'expired' } })
    throw new APIError('Your session has ended. Please start again.', 401)
  }
  const ownerId = typeof row.owner === 'object' ? row.owner!.id : row.owner!
  const accountId = typeof row.account === 'object' ? row.account!.id : row.account!
  const account = await payload.findByID({ collection: 'accounts', id: accountId, overrideAccess: true, depth: 0 })
  const cap = new Date(row.approvedAt ?? Date.now()).getTime() + 10 * 60_000
  await payload.update({ collection: 'atm-sessions', id: row.id, overrideAccess: true, depth: 0, data: { expiresAt: new Date(Math.min(cap, Date.now() + atmLimits().sessionMinutes * 60_000)).toISOString() } })
  return { row, ownerId, account }
}

/**
 * Choose the notes for a payout from the cassettes as they stand. Nothing is taken here: the notes leave the
 * cassette in the same database transaction as the money leaves the account, which refuses if they are gone.
 */
async function planPayout(payload: Payload, atmId: number, kwacha: number, body: Body = {}): Promise<{ plan: Record<number, number> | null; problem?: string }> {
  const a = await payload.findByID({ collection: 'atms', id: atmId, overrideAccess: true, depth: 0 })
  // The customer may choose the exact notes (from the options shown, or their own mix), or which denominations to use.
  if (body.notes !== undefined && body.notes !== null) {
    const problem = chosenNotesProblem(body.notes, kwacha, cassettes(a))
    if (problem) return { plan: null, problem }
    const chosen = body.notes as Record<string, number>
    return { plan: Object.fromEntries(DENOMINATIONS.map(d => [d, chosen[String(d)] ?? 0])) }
  }
  if (Array.isArray(body.denominations)) {
    const allowed = DENOMINATIONS.filter(d => (body.denominations as unknown[]).map(Number).includes(d))
    if (!allowed.length) return { plan: null, problem: 'Choose at least one kind of note.' }
    const plan = planNotes(kwacha, cassettes(a), allowed)
    return plan ? { plan } : { plan: null, problem: `This machine cannot pay that amount in ${allowed.map(d => `K${d}`).join(', ')} notes. Choose other notes.` }
  }
  return { plan: planNotes(kwacha, cassettes(a)) }
}
const asNotes = (plan: Record<number, number>) => Object.fromEntries(DENOMINATIONS.map(d => [d, plan[d] ?? 0])) as Record<10 | 20 | 50 | 100 | 200, number>
const describe = (plan: Record<number, number>) => DENOMINATIONS.filter(d => plan[d]).map(d => `${plan[d]} × K${d}`).join(' + ')
async function withdrawnToday(payload: Payload, ownerId: number) {
  const rows = (await payload.find({ collection: 'atm-transactions', overrideAccess: true, depth: 0, limit: 500, pagination: false, select: { amount: true }, where: { and: [{ owner: { equals: ownerId } }, { type: { in: ['withdrawal', 'cash-code'] } }, { status: { in: ['authorized', 'completed', 'unconfirmed'] } }, { createdAt: { greater_than_equal: startOfLusakaDay() } }] } })).docs
  return rows.reduce((n, r) => n + (r.amount ?? 0), 0)
}
/** Anything the machine never confirmed within 5 minutes is flagged for staff, who check the cash count before reversing. */
async function flagUnconfirmed(payload: Payload, atmId: number) {
  await payload.update({ collection: 'atm-transactions', overrideAccess: true, depth: 0, where: { and: [{ terminal: { equals: atmId } }, { status: { equals: 'authorized' } }, { createdAt: { less_than: new Date(Date.now() - 5 * 60_000).toISOString() } }] }, data: { status: 'unconfirmed', note: 'The machine did not confirm whether cash was paid out.' } }).catch(() => undefined)
}
const config_ = (a: Atm) => ({
  terminal: { terminalId: a.terminalId, name: a.displayName, city: a.location?.city ?? '' },
  acceptsDeposits: a.acceptsDeposits === true, cash: cassettes(a), banking: isBankingLive(), languages: Array.isArray(a.languages) ? a.languages : ['en'],
  limits: { perWithdrawal: atmLimits().perWithdrawal, perDay: atmLimits().perDayWithdrawal, minimum: atmLimits().minimumWithdrawal, perDeposit: atmLimits().perDeposit },
})

function amountFrom(value: unknown) {
  const n = parseKwacha(value)
  if (!n || n <= 0) throw new APIError('Enter an amount in kwacha.', 400)
  return n
}

const countryOf = (a: Atm) => (a.country === 'ZA' ? 'ZA' : 'ZM') as 'ZM' | 'ZA'
/** Seconds a cash quote stays valid (rate and fees locked). */
const quoteSeconds = () => { const n = Number(process.env.ATM_QUOTE_SECONDS); return Number.isInteger(n) && n >= 15 && n <= 300 ? n : 60 }
/** Cash taken today by this customer from accounts in `currency` (debits including fees), Lusaka day. */
async function takenToday(payload: Payload, ownerId: number, currency: 'ZMW' | 'ZAR') {
  const ids = (await payload.find({ collection: 'accounts', overrideAccess: true, depth: 0, limit: 50, pagination: false, select: { currency: true }, where: { owner: { equals: ownerId } } })).docs.filter(a => currencyOf(a.currency) === currency).map(a => a.id)
  if (!ids.length) return 0
  const rows = (await payload.find({ collection: 'atm-transactions', overrideAccess: true, depth: 0, limit: 500, pagination: false, select: { amount: true }, where: { and: [{ account: { in: ids } }, { type: { in: ['withdrawal', 'cash-code'] } }, { status: { in: ['authorized', 'completed', 'unconfirmed'] } }, { createdAt: { greater_than_equal: startOfLusakaDay() } }] } })).docs
  return rows.reduce((n, r) => n + (r.amount ?? 0), 0)
}

/** A refund refused because the payout was already settled as paid. */
class SettledAsPaid extends Error {}

export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    const { operation } = await context.params
    const payload = await getPayload({ config })
    const atm = await terminalFrom(request, payload)
    const body = await readJsonObject(request) as Body
    const bad = (error: string, status = 400) => json({ error }, status)

    if (operation === 'heartbeat' || operation === 'config') {
      await recordHeartbeat(payload, atm.id, typeof body.version === 'string' ? body.version.slice(0, 40) : undefined)
      await flagUnconfirmed(payload, atm.id)
      return json(config_(await payload.findByID({ collection: 'atms', id: atm.id, overrideAccess: true, depth: 0 })))
    }
    if (atm.status === 'maintenance') return bad('This machine is out of service.', 503)

    if (operation === 'qr-start') {
      const code = newSecret(16)
      const expires = new Date(Date.now() + atmLimits().loginSeconds * 1000)
      await payload.create({ collection: 'atm-sessions', overrideAccess: true, depth: 0, data: { codeHash: atmHash(payload, 'code', code), terminal: atm.id, status: 'pending', expiresAt: expires.toISOString() } })
      return json({ code, expiresAt: expires.toISOString(), qr: `manshya:atm:${code}` })
    }
    if (operation === 'qr-status') {
      const code = typeof body.code === 'string' ? body.code : ''
      const row = /^[a-f0-9]{32}$/.test(code) ? (await payload.find({ collection: 'atm-sessions', overrideAccess: true, depth: 1, limit: 1, where: { and: [{ codeHash: { equals: atmHash(payload, 'code', code) } }, { terminal: { equals: atm.id } }] } })).docs[0] : undefined
      if (!row) return json({ status: 'expired' })
      if (row.status === 'pending') return json({ status: new Date(row.expiresAt) < new Date() ? 'expired' : 'pending' })
      if (row.status !== 'approved') return json({ status: 'expired' })
      const token = newSecret(24)
      await payload.update({ collection: 'atm-sessions', id: row.id, overrideAccess: true, depth: 0, data: { status: 'active', tokenHash: atmHash(payload, 'token', token), expiresAt: new Date(Date.now() + atmLimits().sessionMinutes * 60_000).toISOString() } })
      const owner = row.owner as { name?: string } | null, account = row.account as Account | null
      return json({ status: 'active', session: token, customer: { name: (owner?.name ?? '').split(' ')[0] || 'there' }, account: { number: `•••• ${(account?.accountNumber ?? '').slice(-4)}`, type: account?.type, label: account?.nickname || `${account?.type} account` } })
    }

    if (operation === 'cashcode-redeem') {
      requireBankingLive()
      if (atm.codeLockedUntil && new Date(atm.codeLockedUntil) > new Date()) return bad('Cash codes are paused on this machine. Please use the app or try another ATM.', 429)
      const code = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : ''
      if (!isCashCodeFormat(code)) return bad('Enter the 10-digit Cash Send code.')
      const pin = typeof body.pin === 'string' ? body.pin.replace(/\s/g, '') : ''
      const ready = (await payload.find({ collection: 'cash-out-codes', overrideAccess: true, depth: 0, limit: 500, pagination: false, where: { and: [{ status: { equals: 'ready' } }, { expiresAt: { greater_than: new Date().toISOString() } }] } })).docs
      const hit = ready.find(r => r.codeHash && cashCodeMatches(payload, r.reference!, code, r.codeHash))
      if (!hit) {
        const fails = (atm.failedCodeAttempts ?? 0) + 1
        await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, depth: 0, data: fails >= 5 ? { failedCodeAttempts: 0, codeLockedUntil: new Date(Date.now() + 10 * 60_000).toISOString() } : { failedCodeAttempts: fails } })
        return bad('That code is not valid or has expired.', 404)
      }
      await payload.update({ collection: 'atms', id: atm.id, overrideAccess: true, depth: 0, data: { failedCodeAttempts: 0 } })
      const kwacha = hit.amount / 100
      const { plan, problem } = await planPayout(payload, atm.id, kwacha, body)
      if (!plan) return bad(problem ?? 'This machine cannot pay that exact amount right now. Try another ATM. Your code is still valid.', 409)
      const accountId = typeof hit.account === 'object' ? hit.account.id : hit.account, ownerId = typeof hit.owner === 'object' ? hit.owner.id : hit.owner
      const reference = ref()
      // The authorised record commits with the debit and the notes (same as a withdrawal), so the payout can always be settled.
      const atmRecord = (posted: { reference: string }, req: unknown) => payload.create({ collection: 'atm-transactions', req: req as PayloadRequest, overrideAccess: true, depth: 0, data: { reference, terminal: atm.id, type: 'cash-code', status: 'authorized', account: accountId, owner: ownerId, amount: hit.amount, notes: toNotes(plan), ledgerReference: posted.reference, note: `Cash code ${hit.reference}` } })
      // A Cash Send code needs its withdrawal PIN (checked, and wrong PINs counted, by collectCashCode).
      if (hit.pinHash && !/^\d{4}$/.test(pin)) return bad('Enter the 4-digit withdrawal PIN the sender gave you.', 400)
      try { await collectCashCode(payload, { id: hit.id, code, pin, atm: { location: `ATM ${atm.terminalId}`, cassette: { atmId: atm.id, notes: asNotes(plan), direction: 'remove', atMachine: true }, record: atmRecord } }) }
      catch (e) { return bad(e instanceof Error ? e.message : 'We could not use this code.', e instanceof APIError ? e.status : 409) }
      return json({ reference, amount: hit.amount, notes: toNotes(plan) })
    }

    if (operation === 'withdraw-result') {
      const reference = typeof body.reference === 'string' ? body.reference : ''
      const tx = (await payload.find({ collection: 'atm-transactions', overrideAccess: true, depth: 0, limit: 1, where: { and: [{ reference: { equals: reference } }, { terminal: { equals: atm.id } }, { status: { in: ['authorized', 'unconfirmed'] } }] } })).docs[0]
      if (!tx) return bad('Transaction not found.', 404)
      const plan = Object.fromEntries(Object.entries((tx.notes ?? {}) as Record<string, number>).map(([k, v]) => [Number(k), Number(v)]))
      // The device could not tell whether the customer got the cash (communication lost, jam after presenting): never
      // refund or complete on a guess. The payout waits as unconfirmed for staff, who settle it after a cash count.
      if (body.outcome === 'unknown') {
        const flagged = await inLedgerTransaction(payload, undefined, async req => {
          const fresh = await payload.findByID({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0 })
          if (fresh.status !== 'authorized' && fresh.status !== 'unconfirmed') return false
          const detail = typeof body.detail === 'string' ? body.detail.replace(/[^\x20-\x7e]/g, '').slice(0, 120) : ''
          await payload.update({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0, context: { atmSettlement: true }, data: { status: 'unconfirmed', note: `The machine could not confirm whether the cash was taken${detail ? ` (${detail})` : ''}. Count the cassettes before settling.` } })
          return true
        })
        return flagged ? json({ ok: true, unconfirmed: true }) : bad('This payout was already settled.', 409)
      }
      if (body.dispensed === true) {
        // Decided from a fresh read inside the transaction: a payout that staff (or an earlier report) already settled is
        // left as it is, and the sender is told only when this report completes it.
        const completed = await inLedgerTransaction(payload, undefined, async req => {
          const fresh = await payload.findByID({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0 })
          if (fresh.status !== 'authorized' && fresh.status !== 'unconfirmed') return false
          await payload.update({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0, context: { atmSettlement: true }, data: { status: 'completed', note: fresh.note ?? null } })
          return true
        })
        if (!completed) return bad('This payout was already settled.', 409)
        // After the completion committed: a notice that cannot be saved never undoes the record of the cash paid out.
        await cashSendDispensed(payload, { ...tx, terminalLabel: `ATM ${atm.terminalId}` })
        return json({ ok: true })
      }
      // A withdrawal from a quote: everything taken (cost and fees) comes back, and the notes return to their cassettes.
      if (tx.quote) {
        try {
          await reverseAtmCashWithdrawal(payload, undefined, { transactionId: tx.id, reason: `ATM ${atm.terminalId} did not pay out cash`, resolution: { note: 'Machine reported that no cash was paid out. Money and fees returned.' } })
          return json({ ok: true, reversed: true })
        } catch (error) {
          if (error instanceof APIError && error.status === 409 && /settled as paid/.test(error.message)) return bad(error.message, 409)
          await inLedgerTransaction(payload, undefined, async req => {
            const fresh = await payload.findByID({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0 })
            if (fresh.status === 'authorized' || fresh.status === 'unconfirmed') await payload.update({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0, context: { atmSettlement: true }, data: { status: 'unconfirmed', note: 'Machine reported a failed payout and the automatic reversal did not post. Staff must reverse it.' } })
          })
          return bad('We could not return the money automatically. Staff have been alerted.', 409)
        }
      }
      // The machine did not pay out: put the money back and return the notes to the cassette count.
      const accountId = typeof tx.account === 'object' ? tx.account!.id : tx.account!
      try {
        // Postings made since the ATM cash cut-over came out of cash in ATMs (1020): the notes go back with the money.
        // An older posting has no ATM cash line to unwind, so its notes stay as recorded and the next count corrects them.
        const contra = await cashAccountOfPosting(payload, undefined, tx.ledgerReference)
        const cassette = contra === '1020' ? { atmId: atm.id, notes: asNotes(plan), direction: 'add' as const } : undefined
        // The settlement record ("reversed") commits with the refund. If the refund already committed on an earlier
        // attempt, this only completes the settlement: no second credit, no second note return.
        await postAdjustment(payload, undefined, { accountId, kind: 'reversal', direction: 'credit', contra, cassette, amount: tx.amount!, reason: `ATM ${atm.terminalId} did not pay out cash (${tx.reference})`, relatedReference: tx.ledgerReference ?? undefined,
          then: async (_refund, req) => { const fresh = await payload.findByID({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0 }); if (fresh.status === 'completed') throw new SettledAsPaid(); await payload.update({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0, data: { status: 'reversed', note: cassette ? 'Machine reported that no cash was paid out. Money returned.' : 'Machine reported that no cash was paid out. Money returned. This payout predates ATM cash on the ledger: count the cassettes to correct the notes.' } }) } })
        await cashSendNotPaid(payload, tx) // after the refund committed; best effort
        return json({ ok: true, reversed: true })
      } catch (error) {
        // Settled as paid meanwhile: leave it completed, refund nothing.
        if (error instanceof SettledAsPaid) return bad('This payout was already settled as paid. Nothing was refunded.', 409)
        // Otherwise flag it for staff, but only while it is still open (decided from a fresh read in one transaction).
        await inLedgerTransaction(payload, undefined, async req => {
          const fresh = await payload.findByID({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0 })
          if (fresh.status === 'authorized' || fresh.status === 'unconfirmed') await payload.update({ collection: 'atm-transactions', id: tx.id, req: req as PayloadRequest, overrideAccess: true, depth: 0, context: { atmSettlement: true }, data: { status: 'unconfirmed', note: 'Machine reported a failed payout and the automatic reversal did not post. Staff must reverse it.' } })
        })
        return bad('We could not return the money automatically. Staff have been alerted.', 409)
      }
    }

    // ---- Everything below needs a customer session approved in the app ----
    requireBankingLive()
    const { ownerId, account, row: sessionRow } = await sessionFrom(payload, atm, body)
    const own = account as Account
    if (operation === 'end-session') { await payload.update({ collection: 'atm-sessions', id: sessionRow.id, overrideAccess: true, depth: 0, data: { status: 'ended' } }); return json({ ok: true }) }
    if (own.status !== 'active') return bad('This account is not active.', 409)

    // Available excludes funds reserved for card payments, withdrawal requests and bill payments: the ledger refuses to spend them.
    if (operation === 'balance') return json({ balance: own.balance ?? 0, available: (own.balance ?? 0) - await heldAmount(payload, undefined, own.id) })

    if (operation === 'mini-statement') {
      const rows = (await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 5, sort: '-createdAt', where: { account: { equals: own.id } } })).docs
      return json({ balance: own.balance ?? 0, entries: rows.map(r => ({ date: r.createdAt, text: r.narrative, direction: r.direction, amount: r.amount, balanceAfter: r.balanceAfter })) })
    }

    if (operation === 'note-options') {
      // The note mixes this machine can pay for an amount, for the customer to choose from. Nothing is reserved here:
      // the withdrawal checks the chosen notes again, in the same transaction as the money leaves the account.
      const amount = amountFrom(body.amount)
      if (amount % 1000 !== 0) return bad('Choose an amount in multiples of K10.')
      const a = await payload.findByID({ collection: 'atms', id: atm.id, overrideAccess: true, depth: 0 })
      const options = noteOptions(amount / 100, cassettes(a)).map(p => ({ notes: toNotes(p), count: noteCount(p), label: describe(p) }))
      if (!options.length) return bad('This machine cannot pay that exact amount. Try a different amount.', 409)
      return json({ amount, options, available: DENOMINATIONS.filter(d => (cassettes(a)[d] ?? 0) > 0), maxNotes: maxNotes() })
    }

    if (operation === 'withdraw') {
      if (own.type === 'Savings') return bad('Cash is paid from your Everyday or Business account.', 409)
      // The quick kwacha withdrawal (no quote) is only for kwacha accounts at Zambian machines with no ATM fee. Anything
      // else (rand accounts, foreign notes, a fee) needs a quote the customer approved: see cash-quote and cash-withdraw.
      if (currencyOf(own.currency) !== 'ZMW' || countryOf(atm) !== 'ZM' || await atmFeeFor(payload, undefined, { country: 'ZM', cashCurrency: 'ZMW', accountCurrency: 'ZMW' })) return bad('Get a cash quote first, so you can see the fees before you approve.', 409)
      if (!cassettesOf(atm).length) return bad('This machine has no cash loaded.', 409)
      const amount = amountFrom(body.amount), lim = atmLimits()
      if (amount % 1000 !== 0) return bad('Choose an amount in multiples of K10.')
      if (amount < lim.minimumWithdrawal) return bad(`The smallest withdrawal is ${formatMoney(lim.minimumWithdrawal)}.`)
      if (amount > lim.perWithdrawal) return bad(`The most you can take out at an ATM in one go is ${formatMoney(lim.perWithdrawal)}.`)
      if ((await withdrawnToday(payload, ownerId)) + amount > lim.perDayWithdrawal) return bad(`This would take you over your ATM limit of ${formatMoney(lim.perDayWithdrawal)} a day.`, 409)
      if ((own.balance ?? 0) < amount) return bad('Insufficient funds.', 409)
      const { plan, problem } = await planPayout(payload, atm.id, amount / 100, body)
      if (!plan) return bad(problem ?? 'This machine cannot pay that exact amount. Try a different amount.', 409)
      const reference = ref()
      try {
        // The authorised record commits with the debit and the notes, so a cash count always sees this open payout.
        const entry = await postWithdrawal(payload, undefined, { accountId: own.id, amount, reference, payout: `ATM ${atm.terminalId}`, cassette: { atmId: atm.id, notes: asNotes(plan), direction: 'remove', atMachine: true },
          then: (posted, req) => payload.create({ collection: 'atm-transactions', req: req as PayloadRequest, overrideAccess: true, depth: 0, data: { reference, terminal: atm.id, type: 'withdrawal', status: 'authorized', account: own.id, owner: ownerId, amount, notes: toNotes(plan), ledgerReference: posted.reference } }) })
        return json({ reference, amount, notes: toNotes(plan), balanceAfter: entry.balanceAfter })
      } catch (e) {
        return bad(e instanceof Error ? e.message : 'We could not complete the withdrawal.', e instanceof APIError ? e.status : 409)
      }
    }

    if (operation === 'cash-currencies') {
      // The banknote currencies this machine can pay now: notes in a cassette in service, allowed in this country, and
      // (for a currency other than the account's) a current approved rate. Unavailable ones are listed with the reason;
      // the customer chooses, the machine never switches currency by itself.
      const a = await payload.findByID({ collection: 'atms', id: atm.id, overrideAccess: true, depth: 0 })
      const accountCurrency = currencyOf(own.currency), country = countryOf(a)
      const rows = await Promise.all(ledgerCurrencies.map(async (c: LedgerCurrency) => {
        const notes = notesIn(cassettesOf(a), c, true), denominations = LEDGER_CURRENCY_INFO[c].notes.filter(d => (notes[d] ?? 0) > 0)
        if (!denominations.length) return null
        const reason = !(await cashCurrencyAllowed(payload, undefined, country, c)) ? 'Not available in this country.'
          : c !== accountCurrency && !(await approvedCashRate(payload, undefined, accountCurrency, c)) ? 'No exchange rate right now.' : null
        return { currency: c, name: LEDGER_CURRENCY_INFO[c].name, symbol: LEDGER_CURRENCY_INFO[c].symbol, denominations, step: noteStep(c), available: !reason, reason, converted: c !== accountCurrency }
      }))
      return json({ country, accountCurrency, currencies: rows.filter(Boolean), quoteSeconds: quoteSeconds(), maxNotes: maxNotes() })
    }

    if (operation === 'cash-quote') {
      // Shows the customer exactly what they will get and pay before anything moves: notes, rate, fees, total. The quote
      // is locked for a short time and is used once, inside the same transaction as the debit.
      if (own.type === 'Savings') return bad('Cash is paid from your Everyday or Business account.', 409)
      const currency = typeof body.currency === 'string' ? body.currency.toUpperCase() : ''
      if (!isLedgerCurrency(currency)) return bad('Choose a currency.')
      const major = Number(body.amount)
      if (!Number.isSafeInteger(major) || major <= 0) return bad('Enter a whole amount.')
      if (major % noteStep(currency) !== 0) return bad(`Choose an amount in multiples of ${LEDGER_CURRENCY_INFO[currency].symbol}${noteStep(currency)}.`)
      const a = await payload.findByID({ collection: 'atms', id: atm.id, overrideAccess: true, depth: 0 })
      const available = notesIn(cassettesOf(a), currency, true)
      let plan: Record<number, number> | null
      if (body.notes !== undefined && body.notes !== null) {
        const problem = chosenCashProblem(currency, body.notes, major, available)
        if (problem) return bad(problem, 409)
        plan = Object.fromEntries(Object.entries(body.notes as Record<string, number>).map(([k, v]) => [Number(k), v]))
      } else if (Array.isArray(body.denominations)) {
        const allowed = LEDGER_CURRENCY_INFO[currency].notes.filter(d => (body.denominations as unknown[]).map(Number).includes(d))
        if (!allowed.length) return bad('Choose at least one kind of note.')
        plan = planCash(currency, major, available, allowed)
      } else plan = planCash(currency, major, available)
      if (!plan) return bad('This machine cannot pay that exact amount. Try a different amount.', 409)
      const accountCurrency = currencyOf(own.currency), lim = atmLimitsFor(accountCurrency), country = countryOf(a)
      const q = await quoteAtmCash(payload, undefined, { country, accountCurrency, cashCurrency: currency, cashAmount: major * 100 })
      if (!q.converted && q.cashAmount < lim.minimumWithdrawal) return bad(`The smallest withdrawal is ${formatLedgerAmount(lim.minimumWithdrawal, accountCurrency)}.`)
      if (q.debitAmount > lim.perWithdrawal) return bad(`The most you can take out at an ATM in one go is ${formatLedgerAmount(lim.perWithdrawal, accountCurrency)}, fees included.`)
      if ((await takenToday(payload, ownerId, accountCurrency)) + q.debitAmount > lim.perDayWithdrawal) return bad(`This would take you over your ATM limit of ${formatLedgerAmount(lim.perDayWithdrawal, accountCurrency)} a day.`, 409)
      if ((own.balance ?? 0) - await heldAmount(payload, undefined, own.id) < q.debitAmount) return bad('Insufficient funds.', 409)
      const reference = `Q${ref()}`, expiresAt = new Date(Date.now() + quoteSeconds() * 1000).toISOString()
      const notes = Object.fromEntries(LEDGER_CURRENCY_INFO[currency].notes.map(d => [String(d), plan![d] ?? 0]))
      await payload.create({ collection: 'atm-quotes', overrideAccess: true, depth: 0, data: { reference, terminal: atm.id, account: own.id, owner: ownerId, country, cashCurrency: currency, accountCurrency, cashAmount: q.cashAmount, notes, rate: q.rate, inverseRate: q.inverseRate, cost: q.cost, fxFee: q.fxFee, atmFee: q.atmFee, debitAmount: q.debitAmount, converted: q.converted, rateReference: q.rateReference, feeReference: q.feeReference, expiresAt, status: 'open' } })
      const options = body.notes || Array.isArray(body.denominations) ? undefined : cashOptions(currency, major, available).map(p => ({ notes: Object.fromEntries(Object.entries(p).filter(([, c]) => c).map(([d, c]) => [d, c])), label: describeCash(currency, p) }))
      return json({ quote: reference, expiresAt, seconds: quoteSeconds(), cashCurrency: currency, accountCurrency, cashAmount: q.cashAmount, notes, notesLabel: describeCash(currency, plan), rate: q.rate, inverseRate: q.inverseRate, cost: q.cost, fxFee: q.fxFee, atmFee: q.atmFee, debitAmount: q.debitAmount, converted: q.converted, options })
    }

    if (operation === 'cash-withdraw') {
      if (own.type === 'Savings') return bad('Cash is paid from your Everyday or Business account.', 409)
      const quote = typeof body.quote === 'string' && /^QATM[A-Z0-9]{6,40}$/.test(body.quote) ? body.quote : ''
      if (!quote) return bad('Get a cash quote first.')
      const accountCurrency = currencyOf(own.currency), lim = atmLimitsFor(accountCurrency)
      const open = (await payload.find({ collection: 'atm-quotes', overrideAccess: true, depth: 0, limit: 1, where: { reference: { equals: quote } } })).docs[0]
      if (open && open.status === 'open' && (await takenToday(payload, ownerId, accountCurrency)) + open.debitAmount > lim.perDayWithdrawal) return bad(`This would take you over your ATM limit of ${formatLedgerAmount(lim.perDayWithdrawal, accountCurrency)} a day.`, 409)
      const reference = ref()
      try {
        const { entry, quote: q } = await postAtmCashWithdrawal(payload, { quoteReference: quote, accountId: own.id, atmId: atm.id, reference, ownerId,
          // The authorised record commits with the debit and the notes, so a cash count always sees this open payout.
          record: (posted, q, req) => payload.create({ collection: 'atm-transactions', req: req as PayloadRequest, overrideAccess: true, depth: 0, data: { reference, terminal: atm.id, type: 'withdrawal', status: 'authorized', account: own.id, owner: ownerId, amount: q.debitAmount, notes: q.notes as Record<string, number>, cashCurrency: q.cashCurrency, cashAmount: q.cashAmount, quote: q.reference, fees: { fxFee: q.fxFee, atmFee: q.atmFee, currency: q.accountCurrency }, ledgerReference: posted.reference } }) })
        return json({ reference, cashCurrency: q.cashCurrency, cashAmount: q.cashAmount, notes: q.notes, debitAmount: q.debitAmount, fxFee: q.fxFee, atmFee: q.atmFee, accountCurrency: q.accountCurrency, balanceAfter: entry.balanceAfter })
      } catch (e) {
        return bad(e instanceof Error ? e.message : 'We could not complete the withdrawal.', e instanceof APIError ? e.status : 409)
      }
    }

    if (operation === 'deposit') {
      if (!atm.acceptsDeposits) return bad('This machine does not take deposits.', 409)
      const n = (body.notes ?? {}) as Record<string, unknown>, plan: Record<number, number> = {}
      for (const d of DENOMINATIONS) { const c = Number(n[String(d)] ?? 0); if (!Number.isInteger(c) || c < 0 || c > 200) return bad('The note count is not valid.'); plan[d] = c }
      const amount = notesValue(plan) * 100
      if (amount <= 0) return bad('No notes were counted.')
      if (amount > atmLimits().perDeposit) return bad(`The most you can deposit in one go is ${formatMoney(atmLimits().perDeposit)}.`, 409)
      const reference = ref()
      // The machine has already taken the notes: credit them first. The deposit record follows; if it cannot be written
      // the credit stands (the customer keeps their money) and the failure is logged for operations to add the record.
      const entry = await postDeposit(payload, undefined, { accountId: own.id, amount, method: 'atm', externalReference: reference, cassette: { atmId: atm.id, notes: asNotes(plan), direction: 'add' } })
      try { await payload.create({ collection: 'atm-transactions', overrideAccess: true, depth: 0, data: { reference, terminal: atm.id, type: 'deposit', status: 'completed', account: own.id, owner: ownerId, amount, notes: toNotes(plan), ledgerReference: entry.reference } }) }
      catch (error) { payload.logger.error(`[atm] deposit ${entry.reference} credited, but its ATM record was not saved: ${error instanceof Error ? error.message : 'unknown error'}`) }
      return json({ reference, amount, balanceAfter: entry.balanceAfter })
    }

    if (operation === 'lookup') {
      const number = typeof body.accountNumber === 'string' ? body.accountNumber.replace(/\s/g, '') : ''
      if (!isValidAccountNumber(number)) return bad('Check the account number. It does not look right.')
      if (number === own.accountNumber) return bad('That is the account you are sending from.')
      const found = (await payload.find({ collection: 'accounts', overrideAccess: true, depth: 1, limit: 1, where: { and: [{ accountNumber: { equals: number } }, { status: { equals: 'active' } }] } })).docs[0]
      if (!found) return bad('We could not find an active account with that number.', 404)
      return json({ name: maskName(typeof found.owner === 'object' ? found.owner.name : '') })
    }

    if (operation === 'transfer') {
      if (own.type === 'Savings') return bad('Send money from your Everyday or Business account.', 409)
      const to = typeof body.toAccountNumber === 'string' ? body.toAccountNumber.replace(/\s/g, '') : ''
      const amount = amountFrom(body.amount)
      const key = typeof body.idempotencyKey === 'string' && body.idempotencyKey.length >= 16 && body.idempotencyKey.length <= 80 ? body.idempotencyKey : randomUUID()
      const result = await postTransfer(payload, { fromAccountNumber: own.accountNumber, toAccountNumber: to, amount, narrative: `Sent at ATM ${atm.terminalId}`, idempotencyKey: `atm:${key}`, ownerId, fraud: { channel: 'atm-transfer', device: null } })
      const reference = ref()
      if (!result.repeated) await payload.create({ collection: 'atm-transactions', overrideAccess: true, depth: 0, data: { reference, terminal: atm.id, type: 'transfer', status: 'completed', account: own.id, owner: ownerId, amount, ledgerReference: result.transaction.reference } })
      const fresh = await payload.findByID({ collection: 'accounts', id: own.id, overrideAccess: true, depth: 0 })
      return json({ reference, amount, balanceAfter: fresh.balance ?? 0 })
    }
    return bad('Not found.', 404)
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('ATM API error', error instanceof Error ? error.message : error)
    return json({ error: 'The ATM could not complete that. Please try again.' }, 500)
  }
}
