import type { Payload, PayloadRequest } from 'payload'
import { notifyEmail } from './notify'
import { sendPush } from './push'

/** In-app notification, written in the caller's database transaction when one is passed. */
export async function addNotification(payload: Payload, req: Partial<PayloadRequest> | undefined, ownerId: number, title: string, body: string, kind: 'money' | 'security' | 'account' | 'card' | 'info' = 'info') {
  try {
    await payload.create({ collection: 'notifications', req, depth: 0, overrideAccess: true, data: { owner: ownerId, title, body, kind } })
    // A generic phone alert (no amounts or names). Inside a transaction, wait a moment so a payment that rolls back is unlikely to ping.
    setTimeout(() => void sendPush(payload, ownerId, kind), req ? 2000 : 0)
  }
  catch (error) { console.error('[alerts] notification not saved:', error instanceof Error ? error.message : error) }
}

/** Email copy of an alert, when the customer has email alerts on. Call after the money movement has committed. Never throws. */
export async function emailAlert(payload: Payload, ownerId: number, title: string, body: string, force = false) {
  try {
    const user = await payload.findByID({ collection: 'users', id: ownerId, depth: 0, overrideAccess: true })
    if (user.email && (force || user.emailAlerts !== false)) await notifyEmail(user.email, `Manshya: ${title}`, `${body}\n\nIf you did not expect this, call +260 955 548 500 straight away.`)
  } catch (error) { console.error('[alerts] email alert failed:', error instanceof Error ? error.message : error) }
}
export const ownerId = (value: unknown): number => Number(typeof value === 'object' && value ? (value as { id: number }).id : value)
