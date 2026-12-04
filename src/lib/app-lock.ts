import 'server-only'
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'

/**
 * App lock. A PIN (or a passkey, which is the phone's own fingerprint / face check) unlocks a session that is already signed in.
 * It never replaces the password for signing in, and five wrong PINs remove the PIN and end the session.
 * The lock is a cookie signed by the server: while it is present, the server treats this device as signed out of everything.
 */
const LOCK_COOKIE = 'app-lock', CHALLENGE_COOKIE = 'app-wa'
export const MAX_PIN_FAILS = 5

const secret = async () => (await getPayload({ config })).secret
const mac = async (value: string) => createHmac('sha256', await secret()).update(value).digest('base64url')
const cookieOptions = (maxAge: number) => {
  const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.FIGMA_PUBLIC_URL?.startsWith('https://'))
  return { httpOnly: true, secure, sameSite: process.env.FIGMA_PUBLIC_URL && secure ? ('none' as const) : ('lax' as const), path: '/', maxAge }
}

export function hashPin(pin: string) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${scryptSync(pin, salt, 32).toString('hex')}`
}
export function checkPin(pin: string, stored: string | null | undefined) {
  if (!stored) return false
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  const a = scryptSync(pin, Buffer.from(salt, 'hex'), 32), b = Buffer.from(hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
/** Six digits, and not an obvious one (000000, 123456, 654321, 121212...). */
export function pinProblem(pin: unknown): string | null {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) return 'Your PIN must be exactly 6 digits.'
  if (/^(\d)\1{5}$/.test(pin) || '0123456789012345678'.includes(pin) || '9876543210987654321'.includes(pin) || /^(\d\d)\1\1$/.test(pin) || /^(\d{3})\1$/.test(pin)) return 'Choose a PIN that is harder to guess.'
  return null
}

export async function setLocked(userId: number | string) {
  const value = `${userId}.${Date.now()}`
  ;(await cookies()).set(LOCK_COOKIE, `${value}.${await mac(value)}`, cookieOptions(30 * 86_400))
}
export async function clearLocked() { (await cookies()).delete(LOCK_COOKIE) }
export async function isLocked(userId: number | string) {
  const raw = (await cookies()).get(LOCK_COOKIE)?.value
  if (!raw) return false
  const [id, at, sig] = raw.split('.')
  if (!id || !at || !sig) return false
  const expected = await mac(`${id}.${at}`)
  const ok = sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  return ok && String(id) === String(userId)
}

/** Short-lived signed challenge for passkey ceremonies, tied to one purpose and one user. */
export async function setChallenge(challenge: string, purpose: 'register' | 'unlock', userId: number | string) {
  const body = Buffer.from(JSON.stringify({ c: challenge, p: purpose, u: String(userId), e: Date.now() + 5 * 60_000 })).toString('base64url')
  ;(await cookies()).set(CHALLENGE_COOKIE, `${body}.${await mac(body)}`, cookieOptions(300))
}
export async function takeChallenge(purpose: 'register' | 'unlock', userId: number | string) {
  const jar = await cookies(), raw = jar.get(CHALLENGE_COOKIE)?.value
  jar.delete(CHALLENGE_COOKIE)
  if (!raw) return null
  const [body, sig] = raw.split('.')
  if (!body || !sig) return null
  const expected = await mac(body)
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null
  try {
    const v = JSON.parse(Buffer.from(body, 'base64url').toString()) as { c: string; p: string; u: string; e: number }
    return v.p === purpose && v.u === String(userId) && v.e > Date.now() ? v.c : null
  } catch { return null }
}
