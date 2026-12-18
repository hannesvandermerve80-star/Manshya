import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { APIError, type Payload } from 'payload'
import { sendEmail, sendSms } from './notify'

const TTL_MS = 10 * 60_000, COOLDOWN_MS = 60_000, MAX_ATTEMPTS = 5, MAX_PER_HOUR = 5
export type Channel = 'email' | 'phone'

/** Verification codes are required unless OTP_VERIFICATION=off. Remove that variable to turn them back on. */
export const otpRequired = () => (process.env.OTP_VERIFICATION ?? '').trim().toLowerCase() !== 'off'

const hash = (payload: Payload, id: string | number, code: string) => createHmac('sha256', payload.secret).update(`${id}:${code}`).digest('hex')

export async function sendOtp(payload: Payload, userId: number, channel: Channel, destination: string) {
  const recent = await payload.find({ collection: 'otp-challenges', overrideAccess: true, depth: 0, limit: 10, sort: '-createdAt', where: { and: [{ user: { equals: userId } }, { channel: { equals: channel } }, { createdAt: { greater_than: new Date(Date.now() - 3600_000).toISOString() } }] } })
  if (recent.docs[0] && Date.now() - new Date(recent.docs[0].createdAt).getTime() < COOLDOWN_MS) throw new APIError('Please wait a minute before asking for another code.', 429)
  if (recent.totalDocs >= MAX_PER_HOUR) throw new APIError('Too many codes requested. Please try again in an hour.', 429)
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const challenge = await payload.create({ collection: 'otp-challenges', overrideAccess: true, depth: 0, data: { user: userId, channel, destination, codeHash: 'pending', expiresAt: new Date(Date.now() + TTL_MS).toISOString(), attempts: 0 } })
  await payload.update({ collection: 'otp-challenges', id: challenge.id, overrideAccess: true, depth: 0, data: { codeHash: hash(payload, challenge.id, code) } })
  try {
    const text = `Your Manshya verification code is ${code}. It expires in 10 minutes. Never share it with anyone.`
    if (channel === 'email') await sendEmail({ to: destination, subject: 'Your Manshya verification code', text })
    else await sendSms({ to: destination, text })
  } catch (error) {
    await payload.delete({ collection: 'otp-challenges', id: challenge.id, overrideAccess: true })
    console.error('[otp] delivery failed', error instanceof Error ? error.message : error)
    throw new APIError(channel === 'email' ? 'We could not send an email right now. Please try again shortly.' : 'We could not send a text message right now. Please try again shortly.', 503)
  }
}

/** Check and consume a code. Throws on failure. Has no other effect. */
export async function checkOtp(payload: Payload, userId: number, channel: Channel, destination: string, code: string) {
  const found = await payload.find({ collection: 'otp-challenges', overrideAccess: true, depth: 0, limit: 1, sort: '-createdAt', where: { and: [{ user: { equals: userId } }, { channel: { equals: channel } }, { destination: { equals: destination } }, { consumedAt: { exists: false } }] } })
  const challenge = found.docs[0]
  if (!challenge || new Date(challenge.expiresAt).getTime() < Date.now()) throw new APIError('That code has expired. Ask for a new one.', 400)
  if ((challenge.attempts ?? 0) >= MAX_ATTEMPTS) throw new APIError('Too many wrong attempts. Ask for a new code.', 429)
  const given = Buffer.from(hash(payload, challenge.id, code))
  const stored = Buffer.from(challenge.codeHash)
  const ok = /^\d{6}$/.test(code) && given.length === stored.length && timingSafeEqual(given, stored)
  if (!ok) {
    await payload.update({ collection: 'otp-challenges', id: challenge.id, overrideAccess: true, depth: 0, data: { attempts: (challenge.attempts ?? 0) + 1 } })
    throw new APIError('That code is not correct.', 400)
  }
  await payload.update({ collection: 'otp-challenges', id: challenge.id, overrideAccess: true, depth: 0, data: { consumedAt: new Date().toISOString() } })
}

export async function verifyOtp(payload: Payload, userId: number, channel: Channel, destination: string, code: string) {
  await checkOtp(payload, userId, channel, destination, code)
  const now = new Date().toISOString()
  // A verified number replaced by a different one is a contact change (fraud scoring watches the days after one).
  const before = channel === 'phone' ? (await payload.findByID({ collection: 'users', id: userId, overrideAccess: true, depth: 0, select: { verifiedPhone: true } })).verifiedPhone : null
  const changed = channel === 'phone' && Boolean(before) && before !== destination
  await payload.update({ collection: 'users', id: userId, overrideAccess: true, depth: 0, data: (channel === 'email' ? { emailVerifiedAt: now } : { phoneVerifiedAt: now, verifiedPhone: destination, ...(changed ? { contactChangedAt: now } : {}) }) as never })
}
