import { createHash } from 'node:crypto'
import type { Payload } from 'payload'
import { postTransfer } from './ledger'
import { addNotification, emailAlert } from './alerts'
import { formatMoney } from './money'

export const nextDate = (from: Date, frequency: string) => {
  const d = new Date(from)
  if (frequency === 'weekly') d.setUTCDate(d.getUTCDate() + 7)
  else { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())) }
  return d
}

/** Runs every active schedule that is due. Safe to call often and from more than one place: each run has a fixed idempotency key. */
export async function runDueSchedules(payload: Payload, now = new Date()) {
  const due = await payload.find({ collection: 'scheduled-transfers', overrideAccess: true, depth: 1, limit: 100, pagination: false, where: { and: [{ status: { equals: 'active' } }, { nextRunAt: { less_than_equal: now.toISOString() } }] } })
  let ran = 0, failed = 0
  for (const s of due.docs) {
    const owner = typeof s.owner === 'object' ? s.owner : null, account = typeof s.account === 'object' ? s.account : null
    const runAt = new Date(s.nextRunAt)
    const key = `${uuidFrom(`${s.id}-${runAt.toISOString()}`)}`
    let result = 'Sent'
    try {
      if (!owner || !account) throw new Error('Account not found.')
      await postTransfer(payload, { fromAccountNumber: account.accountNumber, toAccountNumber: s.toAccountNumber, amount: s.amount, narrative: s.narrative ?? 'Scheduled transfer', idempotencyKey: key, ownerId: owner.id })
      ran++
      await addNotification(payload, undefined, owner.id, 'Scheduled transfer sent', `${formatMoney(s.amount)} was sent to ${s.toAccountNumber}.`, 'money')
    } catch (e) {
      failed++; result = (e instanceof Error ? e.message : 'Could not be sent.').slice(0, 280)
      if (owner) { await addNotification(payload, undefined, owner.id, 'Scheduled transfer not sent', `${formatMoney(s.amount)} to ${s.toAccountNumber} could not be sent. ${result}`, 'money'); void emailAlert(payload, owner.id, 'Scheduled transfer not sent', `${formatMoney(s.amount)} to ${s.toAccountNumber} could not be sent. ${result}`) }
    }
    const ok = result === 'Sent'
    const next = s.frequency === 'once' ? null : nextDate(runAt, s.frequency)
    const ended = s.frequency === 'once' || (next && s.endsAt && next > new Date(s.endsAt))
    const failures = ok ? 0 : (s.failures ?? 0) + 1
    await payload.update({ collection: 'scheduled-transfers', id: s.id, overrideAccess: true, depth: 0, data: { lastRunAt: now.toISOString(), lastResult: result, failures, nextRunAt: (next ?? runAt).toISOString(), status: failures >= 3 ? 'stopped' : ok && ended ? 'completed' : 'active' } })
  }
  return { due: due.docs.length, ran, failed }
}

/** Deterministic UUID-shaped key so the same schedule run is never sent twice. */
function uuidFrom(seed: string) {

  const h = createHash('sha256').update(seed).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}
