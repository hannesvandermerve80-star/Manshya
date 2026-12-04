import type { Payload } from 'payload'

/** Web Push needs a VAPID key pair in the environment. Without it, push stays off and the app hides the option. */
export const pushReady = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
export const pushPublicKey = () => (pushReady() ? process.env.VAPID_PUBLIC_KEY! : null)
type WebPush = typeof import('web-push')
let lib: WebPush | null = null
async function setup() {
  if (lib) return lib
  const mod = (await import('web-push')) as unknown as { default?: WebPush } & WebPush
  const webpush = mod.default ?? mod
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:support@manshya.com', process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!)
  lib = webpush
  return webpush
}

/**
 * Tells a customer's devices that something is waiting. The text is deliberately generic: a lock screen can be read by anyone nearby,
 * so amounts, names and account numbers are never sent. Best effort, never throws.
 */
export async function sendPush(payload: Payload, ownerId: number, kind: string) {
  if (!pushReady()) return
  try {
    const user = await payload.findByID({ collection: 'users', id: ownerId, depth: 0, overrideAccess: true })
    if (!user.pushEnabled) return
    const webpush = await setup()
    const subs = await payload.find({ collection: 'push-subscriptions', overrideAccess: true, depth: 0, limit: 20, where: { owner: { equals: ownerId } } })
    const body = JSON.stringify({ title: 'Manshya', body: kind === 'security' ? 'A security alert is waiting. Open the app to review it.' : 'You have a new notification. Open the app to read it.', url: '/app?tab=more' })
    await Promise.all(subs.docs.map(async s => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 3600, urgency: kind === 'security' ? 'high' : 'normal' }) }
      catch (e) {
        const status = (e as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) await payload.delete({ collection: 'push-subscriptions', id: s.id, overrideAccess: true }).catch(() => undefined)
        else console.error('[push] not delivered', status ?? (e instanceof Error ? e.message : e))
      }
    }))
  } catch (e) { console.error('[push] failed', e instanceof Error ? e.message : e) }
}
