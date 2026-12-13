/**
 * The other directors listed when a customer requests a Business account (the customer is the first director). Shared
 * by the app and the server, so both apply the same rules. Staff check each director against the company register and
 * their ID before approving the account.
 */
export type Director = { fullName: string; idNumber: string; phone: string }
export const MAX_OTHER_DIRECTORS = 9

/** Clean and check the directors sent with a request. Returns the cleaned list and any errors, keyed like directors.0.fullName. */
export function checkDirectors(input: unknown): { directors: Director[]; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  if (input === undefined || input === null) return { directors: [], errors }
  if (!Array.isArray(input)) return { directors: [], errors: { directors: 'Invalid directors.' } }
  if (input.length > MAX_OTHER_DIRECTORS) return { directors: [], errors: { directors: `At most ${MAX_OTHER_DIRECTORS} other directors.` } }
  const seen = new Set<string>()
  const directors = input.map((raw, i) => {
    const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const fullName = String(d.fullName ?? '').normalize('NFC').replace(/\s+/g, ' ').trim()
    const idNumber = String(d.idNumber ?? '').replace(/\s+/g, '').toUpperCase()
    const phone = String(d.phone ?? '').replace(/[\s-]/g, '')
    if (!/^\p{L}[\p{L}\p{M} .'-]{2,99}$/u.test(fullName) || !fullName.includes(' ')) errors[`directors.${i}.fullName`] = 'Enter first and last name'
    if (!/^[A-Z0-9/]{6,30}$/.test(idNumber)) errors[`directors.${i}.idNumber`] = 'Invalid NRC or passport number'
    // An NRC may be written with or without its slashes (123456/78/1 or 123456781): compare without them.
    const key = idNumber.replace(/\//g, '')
    if (!errors[`directors.${i}.idNumber`] && seen.has(key)) errors[`directors.${i}.idNumber`] = 'Already listed'
    seen.add(key)
    if (phone && !/^\+?\d{9,15}$/.test(phone)) errors[`directors.${i}.phone`] = 'Invalid phone number'
    return { fullName, idNumber, phone }
  })
  return { directors, errors }
}
