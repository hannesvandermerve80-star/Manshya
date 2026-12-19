/**
 * Devices and sign-ins (account takeover protection).
 * Each browser or phone gets a long random device id in an httpOnly cookie; only its HMAC is stored. A customer's
 * first device is trusted. A new device is "new" until the customer confirms it with a one-time code, or until it has
 * been in use for NEW_DEVICE_HOURS (default 24). On a new device the customer can use their own accounts but cannot
 * move money to others, add beneficiaries, change contact details, set an App PIN or fingerprint, or see card details.
 * A revoked device is signed out on its next request. Every sign-in, and every failed one, is logged.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { APIError, type Payload } from 'payload'

export const DEVICE_COOKIE = 'manshya-device'
export const newDeviceId = () => randomBytes(32).toString('hex')
export const deviceHash = (payload: Payload, id: string) => createHmac('sha256', payload.secret).update(`device:${id}`).digest('hex')
export const validDeviceId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
export const emailHash = (payload: Payload, email: string) => createHmac('sha256', payload.secret).update(`login-email:${email.trim().toLowerCase()}`).digest('hex')

/** Hours a new device waits before it is trusted without a code: NEW_DEVICE_HOURS (1 to 168), default 24. */
export const newDeviceHours = (env: Record<string, string | undefined> = process.env) => { const n = Number(env.NEW_DEVICE_HOURS); return Number.isFinite(n) && n >= 1 && n <= 168 ? n : 24 }

export type DeviceLike = { status?: string | null; firstSeenAt?: string | null }
/** Whether a device may do sensitive things now. */
export function deviceTrusted(d: DeviceLike | null | undefined, now = Date.now(), env?: Record<string, string | undefined>) {
  if (!d || d.status === 'revoked') return false
  if (d.status === 'trusted') return true
  return Boolean(d.firstSeenAt) && now - Date.parse(String(d.firstSeenAt)) >= newDeviceHours(env) * 3_600_000
}

/** A short, readable name for a device from its user agent: "Chrome on Android", "Safari on iPhone". */
export function describeAgent(ua: string | null | undefined): string {
  const s = String(ua ?? '')
  const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : 'unknown system'
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'Browser'
  return `${browser} on ${os}`
}

/** Actions refused on a device that is not trusted yet. */
export const sensitiveActions = ['transfer-to-others', 'withdraw', 'beneficiary-save', 'cash-send', 'bill-pay', 'schedule-create', 'contact-change-send', 'contact-change-verify', 'card-secure', 'atm-approve', 'pin-set', 'passkey-register'] as const
export type SensitiveAction = (typeof sensitiveActions)[number]
export const NEW_DEVICE_MESSAGE = `For your safety, this is limited on a new device. Confirm this device with a code under Security, or wait ${newDeviceHours()} hours.`

type Found = { id: number | string; status?: string | null; firstSeenAt?: string | null; trustedBy?: string | null; user?: unknown }
const ownerId = (d: Found) => String(typeof d.user === 'object' && d.user ? (d.user as { id: number | string }).id : d.user)

/** The device a request comes from, for this customer; null when the cookie is missing or the device is someone else's. */
export async function deviceFor(payload: Payload, userId: number | string, deviceId: string | undefined): Promise<Found | null> {
  if (!validDeviceId(deviceId)) return null
  const d = (await payload.find({ collection: 'devices', depth: 0, limit: 1, overrideAccess: true, where: { idHash: { equals: deviceHash(payload, deviceId) } } })).docs[0] as Found | undefined
  return d && ownerId(d) === String(userId) ? d : null
}

/** Refuse a sensitive action from a device that is not trusted yet (or unknown). */
export async function requireTrustedDevice(payload: Payload, userId: number | string, deviceId: string | undefined) {
  if (!deviceTrusted(await deviceFor(payload, userId, deviceId))) throw new APIError(NEW_DEVICE_MESSAGE, 403)
}

/**
 * Record a successful sign-in: register or refresh the device (a customer's first device is trusted), log the event,
 * and return whether the device is new to this customer so they can be alerted.
 */
export async function recordSignIn(payload: Payload, input: { userId: number | string; deviceId: string; userAgent: string | null; ip: string | null }) {
  const idHash = deviceHash(payload, input.deviceId), label = describeAgent(input.userAgent), now = new Date().toISOString()
  const existing = (await payload.find({ collection: 'devices', depth: 0, limit: 1, overrideAccess: true, where: { idHash: { equals: idHash } } })).docs[0] as Found | undefined
  let device: Found, isNew = false
  if (existing && ownerId(existing) === String(input.userId)) {
    device = await payload.update({ collection: 'devices', id: existing.id, depth: 0, overrideAccess: true, data: { lastSeenAt: now, lastIp: input.ip ?? undefined, label } }) as Found
  } else {
    // A device id seen with another customer is not reused: the caller issues a fresh id for this customer.
    if (existing) throw new Error('device-id-in-use')
    const has = await payload.count({ collection: 'devices', overrideAccess: true, where: { user: { equals: input.userId } } })
    const first = has.totalDocs === 0
    device = await payload.create({ collection: 'devices', depth: 0, overrideAccess: true, data: { user: input.userId as number, idHash, label, firstSeenAt: now, lastSeenAt: now, firstIp: input.ip ?? undefined, lastIp: input.ip ?? undefined, status: first ? 'trusted' : 'new', trustedAt: first ? now : undefined, trustedBy: first ? 'first-device' : undefined } }) as Found
    isNew = !first
  }
  await payload.create({ collection: 'login-events', depth: 0, overrideAccess: true, data: { user: input.userId as number, outcome: 'success', device: device.id as number, label, ip: input.ip ?? undefined, newDevice: isNew } })
  return { device, isNew, label }
}

/** Record a failed sign-in: the customer when the email is known, else only a keyed hash of the email typed. */
export async function recordFailedSignIn(payload: Payload, input: { email: string; userAgent: string | null; ip: string | null }) {
  const user = (await payload.find({ collection: 'users', depth: 0, limit: 1, overrideAccess: true, where: { email: { equals: input.email.trim().toLowerCase() } } })).docs[0]
  await payload.create({ collection: 'login-events', depth: 0, overrideAccess: true, data: { user: user?.id, emailHash: user ? undefined : emailHash(payload, input.email), outcome: 'failed', label: describeAgent(input.userAgent), ip: input.ip ?? undefined } })
  return user?.id ?? null
}

/**
 * A signed-in request from a browser this customer has no device record for: a session started before devices were
 * recorded, or a cleared cookie. Without a record such a browser could never become trusted (no 24-hour clock, no
 * code to confirm), so sensitive actions were refused for good. Record it now as a new device: it is never trusted
 * automatically, because no password sign-in proved it, so the usual wait or a confirmation code applies.
 * Returns the device id to keep in the cookie (a fresh one when the given id is missing or someone else's).
 */
export async function adoptDevice(payload: Payload, input: { userId: number | string; deviceId: string | undefined; userAgent: string | null; ip: string | null }): Promise<{ id: string; device: Found }> {
  let id = validDeviceId(input.deviceId) ? input.deviceId : newDeviceId()
  const existing = (await payload.find({ collection: 'devices', depth: 0, limit: 1, overrideAccess: true, where: { idHash: { equals: deviceHash(payload, id) } } })).docs[0] as Found | undefined
  if (existing && ownerId(existing) === String(input.userId)) return { id, device: existing }
  if (existing) id = newDeviceId()
  const now = new Date().toISOString(), label = describeAgent(input.userAgent)
  const device = await payload.create({ collection: 'devices', depth: 0, overrideAccess: true, data: { user: input.userId as number, idHash: deviceHash(payload, id), label, firstSeenAt: now, lastSeenAt: now, firstIp: input.ip ?? undefined, lastIp: input.ip ?? undefined, status: 'new' } }) as Found
  return { id, device }
}
