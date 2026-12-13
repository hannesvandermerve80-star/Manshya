import { createHash } from 'node:crypto'
import type { Payload, PayloadRequest } from 'payload'
import { inLedgerTransaction, postTransfer } from './ledger'
import { emailAlert } from './alerts'
import { sendPush } from './push'
import { formatMoney } from './money'

export const nextDate = (from: Date, frequency: string) => {
  const d = new Date(from)
  if (frequency === 'weekly') d.setUTCDate(d.getUTCDate() + 7)
  else { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())) }
  return d
}

/**
 * Runs every active schedule that is due. Safe to call often and from more than one place: each run has a fixed
 * idempotency key. Each schedule is re-read under the ledger lock before it runs, and the transfer and the schedule's
 * new state commit together, so a schedule cancelled meanwhile (by the customer, or by removing the beneficiary) never
 * runs and is never made active again.
 */
export async function runDueSchedules(payload: Payload, now = new Date()) {
  const due = await payload.find({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, limit: 100, pagination: false, where: { and: [{ status: { equals: 'active' } }, { nextRunAt: { less_than_equal: now.toISOString() } }] } })
  let ran = 0, failed = 0, skipped = 0
  for (const listed of due.docs) {
    const runAt = new Date(listed.nextRunAt)
    const key = `${uuidFrom(`${listed.id}-${runAt.toISOString()}`)}`
    const fresh = async (req: Partial<PayloadRequest>) => {
      const s = await payload.findByID({ collection: 'scheduled-transfers', id: listed.id, req: req as PayloadRequest, overrideAccess: true, depth: 1, disableErrors: true })
      return s && s.status === 'active' && new Date(s.nextRunAt).getTime() === runAt.getTime() ? s : null
    }
    const nextState = (s: { frequency: string; endsAt?: string | null; failures?: number | null }, ok: boolean, result: string) => {
      const next = s.frequency === 'once' ? null : nextDate(runAt, s.frequency)
      const ended = s.frequency === 'once' || (next && s.endsAt && next > new Date(s.endsAt))
      const failures = ok ? 0 : (s.failures ?? 0) + 1
      return { lastRunAt: now.toISOString(), lastResult: result, failures, nextRunAt: (next ?? runAt).toISOString(), status: failures >= 3 ? 'stopped' : ok && ended ? 'completed' : 'active' }
    }
    let sent: { ownerId: number | string; amount: number; to: string } | null = null
    let failure: { ownerId: number | string | null; amount: number; to: string; result: string } | null = null
    try {
      // The fresh check, the transfer and the schedule's new state commit together.
      sent = await inLedgerTransaction(payload, undefined, async req => {
        const s = await fresh(req)
        if (!s) return null
        const owner = typeof s.owner === 'object' ? s.owner : null, account = typeof s.account === 'object' ? s.account : null
        if (!owner || !account) throw new Error('Account not found.')
        await postTransfer(payload, { fromAccountNumber: account.accountNumber, toAccountNumber: s.toAccountNumber, amount: s.amount, narrative: s.narrative ?? 'Scheduled transfer', idempotencyKey: key, ownerId: owner.id })
        await payload.update({ collection: 'scheduled-transfers', id: s.id, req: req as PayloadRequest, overrideAccess: true, depth: 0, data: nextState(s, true, 'Sent') as never })
        return { ownerId: owner.id, amount: s.amount, to: s.toAccountNumber }
      })
      if (!sent) { skipped++; continue }
      ran++
      // The payment has committed. The notice follows, best effort: a notice that cannot be saved never holds back money.
      try { await payload.create({ collection: 'notifications', depth: 0, overrideAccess: true, data: { owner: sent.ownerId as number, title: 'Scheduled transfer sent', body: `${formatMoney(sent.amount)} was sent to ${sent.to}.`, kind: 'money' } }) }
      catch (e) { payload.logger.warn(`[schedules] sent notice for schedule ${listed.id} not saved: ${e instanceof Error ? e.message : 'unknown error'}`) }
    } catch (e) {
      const result = (e instanceof Error ? e.message : 'Could not be sent.').slice(0, 280)
      // Recorded only if the schedule is still active and due: a cancelled schedule stays cancelled.
      failure = await inLedgerTransaction(payload, undefined, async req => {
        const s = await fresh(req)
        if (!s) return null
        await payload.update({ collection: 'scheduled-transfers', id: s.id, req: req as PayloadRequest, overrideAccess: true, depth: 0, data: nextState(s, false, result) as never })
        const ownerId = typeof s.owner === 'object' && s.owner ? s.owner.id : null
        return { ownerId, amount: s.amount, to: s.toAccountNumber, result }
      }).catch(err => { payload.logger.error(`[schedules] could not record the failure of schedule ${listed.id}: ${err instanceof Error ? err.message : 'unknown error'}`); return null })
      if (!failure) { skipped++; continue }
      failed++
      // The failure is recorded. Its notice follows, best effort: a notice error never stops the remaining schedules.
      if (failure.ownerId) {
        try { await payload.create({ collection: 'notifications', depth: 0, overrideAccess: true, data: { owner: failure.ownerId as number, title: 'Scheduled transfer not sent', body: `${formatMoney(failure.amount)} to ${failure.to} could not be sent. ${failure.result}`, kind: 'money' } }) }
        catch (err) { payload.logger.warn(`[schedules] failure notice for schedule ${listed.id} not saved: ${err instanceof Error ? err.message : 'unknown error'}`) }
      }
    }
    // Push and email go out only after the run committed.
    if (sent) void Promise.resolve().then(() => sendPush(payload, sent!.ownerId as number, 'money')).catch(() => {})
    if (failure?.ownerId) { void Promise.resolve().then(() => sendPush(payload, failure!.ownerId as number, 'money')).catch(() => {}); void emailAlert(payload, failure.ownerId as number, 'Scheduled transfer not sent', `${formatMoney(failure.amount)} to ${failure.to} could not be sent. ${failure.result}`) }
  }
  return { due: due.docs.length, ran, failed, skipped }
}

/** Deterministic UUID-shaped key so the same schedule run is never sent twice. */
function uuidFrom(seed: string) {

  const h = createHash('sha256').update(seed).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}
