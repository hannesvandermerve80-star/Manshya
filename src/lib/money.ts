/** Money is stored as whole ngwee (1 kwacha = 100 ngwee) so balances never suffer floating point drift. */
import { formatAmount } from './currency'
export const CURRENCY = 'ZMW'
/** An amount in minor units with its currency symbol. Kwacha unless a currency is given. */
export const formatMoney = (minor: number, currency?: unknown) => formatAmount(minor, currency)

/** Parse a kwacha amount typed by a person ("1,250.50") into ngwee. Returns null if invalid. */
export function parseKwacha(input: unknown): number | null {
  const text = typeof input === 'number' ? String(input) : typeof input === 'string' ? input.trim().replace(/,/g, '') : ''
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null
}

/** Manshya account numbers are 12 digits: "10" + 9 random digits + a Luhn check digit, which catches typing mistakes. */
export function luhnCheckDigit(body: string): number {
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    let digit = Number(body[body.length - 1 - i])
    if (i % 2 === 0) { digit *= 2; if (digit > 9) digit -= 9 }
    sum += digit
  }
  return (10 - (sum % 10)) % 10
}
export const isValidAccountNumber = (value: string) => /^10\d{10}$/.test(value) && luhnCheckDigit(value.slice(0, -1)) === Number(value.at(-1))

/** "Mary Banda" -> "Mary B." so account lookups do not reveal full names. */
export function maskName(name?: string | null) {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'Manshya customer'
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts.at(-1)![0]}.`
}

/**
 * The error to show for an amount typed in the app, or undefined when it is acceptable. Stricter than the server's
 * parseKwacha: commas are accepted only as thousands separators (1,250.50), so an ambiguous entry such as 1,50 is refused
 * rather than read as 150. Then the minimum and optional maximum in ngwee. Shown only when something is wrong.
 */
export const isAmountText = (text: string) => /^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(text.trim()) && parseKwacha(text) !== null
export function amountProblem(text: string, min: number, max?: number): string | undefined {
  if (!isAmountText(text)) return 'Invalid amount'
  const n = parseKwacha(text)
  if (n === null) return 'Invalid amount'
  if (n < min) return `Minimum ${formatMoney(min)}`
  if (max !== undefined && n > max) return `Maximum ${formatMoney(max)}`
}
