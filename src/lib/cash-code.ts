import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import type { Payload } from 'payload'

/**
 * Cash Send codes. A code is 10 random digits from the operating system's secure random source (10^10 possibilities),
 * only a keyed hash of it is stored, and it is paid out once, with the withdrawal PIN the sender chose. Codes from
 * before Cash Send had 8 digits and no PIN; they are still honoured until they expire.
 */
export const CASH_CODE_DIGITS = 10
export const MAX_CASH_PIN_FAILS = 3
/** How long a code can be redeemed: CASH_SEND_EXPIRY_HOURS, 1 to 168 hours (default 24). */
export const cashSendHours = () => {
  const h = Math.round(Number(process.env.CASH_SEND_EXPIRY_HOURS || 24))
  return Number.isFinite(h) && h >= 1 && h <= 168 ? h : 24
}
/** @deprecated kept for older imports; use cashSendHours(). */
export const CASH_CODE_HOURS = 24
export const cashOutLimitNgwee = () => Math.round(Number(process.env.CASH_OUT_LIMIT_ZMW || 5000) * 100)
export const newCashCode = () => String(randomInt(0, 10 ** CASH_CODE_DIGITS)).padStart(CASH_CODE_DIGITS, '0')
/** A code as typed: 10 digits (Cash Send) or 8 digits (older cash codes). */
export const isCashCodeFormat = (code: string) => /^\d{10}$/.test(code) || /^\d{8}$/.test(code)
/** Only a keyed hash of the code is stored, so staff and the database never hold the code itself. */
export const hashCashCode = (payload: Payload, reference: string, code: string) => createHmac('sha256', payload.secret).update(`cash:${reference}:${code}`).digest('hex')
export function cashCodeMatches(payload: Payload, reference: string, code: string, stored: string) {
  const a = Buffer.from(hashCashCode(payload, reference, code.replace(/\s/g, ''))), b = Buffer.from(stored)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** The withdrawal PIN the sender chooses: 4 digits, and not an obvious one (0000, 1234, 4321, 1212...). */
export function withdrawalPinProblem(pin: unknown): string | null {
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return 'The withdrawal PIN must be exactly 4 digits.'
  if (/^(\d)\1{3}$/.test(pin) || '01234567890123'.includes(pin) || '98765432109876'.includes(pin) || /^(\d\d)\1$/.test(pin)) return 'Choose a withdrawal PIN that is harder to guess.'
  return null
}
