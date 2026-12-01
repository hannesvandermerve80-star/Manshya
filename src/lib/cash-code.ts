import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import type { Payload } from 'payload'

export const CASH_CODE_HOURS = 24
export const cashOutLimitNgwee = () => Math.round(Number(process.env.CASH_OUT_LIMIT_ZMW || 5000) * 100)
export const newCashCode = () => String(randomInt(0, 1e8)).padStart(8, '0')
/** Only a keyed hash of the code is stored, so staff and the database never hold the code itself. */
export const hashCashCode = (payload: Payload, reference: string, code: string) => createHmac('sha256', payload.secret).update(`cash:${reference}:${code}`).digest('hex')
export function cashCodeMatches(payload: Payload, reference: string, code: string, stored: string) {
  const a = Buffer.from(hashCashCode(payload, reference, code.replace(/\s/g, ''))), b = Buffer.from(stored)
  return a.length === b.length && timingSafeEqual(a, b)
}
