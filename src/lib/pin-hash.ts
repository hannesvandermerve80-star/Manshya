import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

/**
 * PINs are stored only as a salted scrypt hash (a fresh 16-byte salt per PIN), never in plain text, and compared in
 * constant time. Used for the App PIN and for Cash Send withdrawal PINs.
 */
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
