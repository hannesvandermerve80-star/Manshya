/**
 * Customer exchange rates between rand and kwacha, and the arithmetic of a conversion. Pure: no database here, so the
 * calculations can be tested against independently worked examples.
 *
 * A rate is "1 unit of `from` = rate units of `to`", entered by treasury as a decimal with up to 8 places and approved
 * by a second staff member. Each direction has its own rate (buy and sell differ). Conversions use integers only:
 * the recipient amount is rounded down to the minor unit, and the fee is rounded up.
 */
import type { Currency } from './currency'

export const RATE_SCALE = 100_000_000n // 8 decimal places
export const RATE_PATTERN = /^(0|[1-9]\d{0,5})(\.\d{1,8})?$/

/** "1.23456789" as an integer scaled by 10^8, or null when it is not a positive rate with at most 8 decimals. */
export function parseRate(text: unknown): bigint | null {
  if (typeof text !== 'string' || !RATE_PATTERN.test(text.trim())) return null
  const [whole, fraction = ''] = text.trim().split('.')
  const scaled = BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(8, '0'))
  return scaled > 0n ? scaled : null
}
export const formatRate = (scaled: bigint) => `${scaled / RATE_SCALE}.${(scaled % RATE_SCALE).toString().padStart(8, '0')}`.replace(/\.?0+$/, '')

export type FxTerms = { from: Currency; to: Currency; rate: string; feeBps: number; feeMinimum: number }
export type FxQuote = { from: Currency; to: Currency; rate: string; sendAmount: number; fee: number; debitAmount: number; receiveAmount: number }

/** Validate terms entered by treasury. Returns the problem, or null. */
export function fxTermsProblem(t: Partial<FxTerms>): string | null {
  if (!t.from || !t.to || t.from === t.to) return 'Choose two different currencies.'
  if (!parseRate(t.rate)) return 'Enter the rate as a positive number with up to 8 decimals.'
  if (!Number.isInteger(t.feeBps) || (t.feeBps as number) < 0 || (t.feeBps as number) > 1000) return 'The fee is 0 to 1000 basis points (0% to 10%).'
  if (!Number.isSafeInteger(t.feeMinimum) || (t.feeMinimum as number) < 0 || (t.feeMinimum as number) > 1_000_000) return 'The minimum fee is 0 to 10,000.00.'
  return null
}

/**
 * The conversion of `sendAmount` (minor units of `from`): fee = max(minimum, ceil(send × bps / 10 000)), charged in
 * `from` on top of the amount sent; the recipient gets floor(send × rate) in `to`. Throws on amounts too large to be safe.
 */
export function quote(terms: FxTerms, sendAmount: number): FxQuote {
  const rate = parseRate(terms.rate)
  if (!rate) throw new Error('Invalid rate.')
  if (!Number.isSafeInteger(sendAmount) || sendAmount <= 0) throw new Error('Invalid amount.')
  const send = BigInt(sendAmount)
  const pct = (send * BigInt(terms.feeBps) + 9_999n) / 10_000n
  const fee = pct > BigInt(terms.feeMinimum) ? pct : BigInt(terms.feeMinimum)
  const receive = (send * rate) / RATE_SCALE
  const debit = send + fee
  if (debit > BigInt(Number.MAX_SAFE_INTEGER) || receive > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Amount is too large.')
  return { from: terms.from, to: terms.to, rate: formatRate(rate), sendAmount, fee: Number(fee), debitAmount: Number(debit), receiveAmount: Number(receive) }
}

/** How long an approved rate may be used: FX_RATE_MAX_AGE_HOURS (1 to 168), default 24. */
export const rateMaxAgeHours = (env: Record<string, string | undefined> = process.env) => {
  const n = Number(env.FX_RATE_MAX_AGE_HOURS)
  return Number.isFinite(n) && n >= 1 && n <= 168 ? n : 24
}
