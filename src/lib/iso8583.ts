/**
 * ISO 8583 (1987, ASCII encoding) for the card network: a codec for the data elements Manshya uses, and the mapping
 * between ISO messages and the four normalised card operations (src/lib/card-network.ts, src/lib/card-auth.ts).
 *
 * Encoding: 4-digit MTI, then the primary bitmap (16 hex characters; bit 1 set when a secondary bitmap of 16 more
 * follows), then the present fields in order. Fixed fields are padded (numeric with leading zeros, text with trailing
 * spaces); LLVAR and LLLVAR fields carry a 2- or 3-digit length.
 *
 * Card data never enters Manshya: a message carrying a card number (2), expiry (14), track data (35, 36, 45), a PIN
 * block (52) or chip data (55) is refused before anything else is read. Cards are identified by the processor's token,
 * carried in field 48 as the tag "TK" (TLV: 2-letter tag, 3-digit length, value).
 *
 * Message authentication codes (fields 64/128) and the network's key management are not implemented: they belong to a
 * real network connection, added only with a signed contract (see CLAUDE.md). The sandbox adapter authenticates the
 * transport with an HMAC instead.
 */

type Kind = 'n' | 'an' | 'ans'
type FieldSpec = { name: string; kind: Kind; length: number; variable?: 2 | 3 }
export const FIELDS: Record<number, FieldSpec> = {
  3: { name: 'Processing code', kind: 'n', length: 6 },
  4: { name: 'Amount, transaction', kind: 'n', length: 12 },
  7: { name: 'Transmission date and time', kind: 'n', length: 10 },
  11: { name: 'System trace audit number', kind: 'n', length: 6 },
  12: { name: 'Time, local transaction', kind: 'n', length: 6 },
  13: { name: 'Date, local transaction', kind: 'n', length: 4 },
  18: { name: 'Merchant category code', kind: 'n', length: 4 },
  22: { name: 'POS entry mode', kind: 'n', length: 3 },
  32: { name: 'Acquiring institution id', kind: 'n', length: 11, variable: 2 },
  37: { name: 'Retrieval reference number', kind: 'an', length: 12 },
  38: { name: 'Authorisation id response', kind: 'an', length: 6 },
  39: { name: 'Response code', kind: 'an', length: 2 },
  41: { name: 'Card acceptor terminal id', kind: 'ans', length: 8 },
  42: { name: 'Card acceptor id', kind: 'ans', length: 15 },
  43: { name: 'Card acceptor name and location', kind: 'ans', length: 40 },
  48: { name: 'Additional data, private', kind: 'ans', length: 999, variable: 3 },
  49: { name: 'Currency code, transaction', kind: 'n', length: 3 },
  70: { name: 'Network management code', kind: 'n', length: 3 },
  90: { name: 'Original data elements', kind: 'n', length: 42 },
}
/** Card data fields: never accepted. */
export const FORBIDDEN_FIELDS = [2, 14, 35, 36, 45, 52, 55] as const

export type IsoMessage = { mti: string; fields: Record<number, string> }
export class IsoError extends Error {}

const PATTERN: Record<Kind, RegExp> = { n: /^[0-9]*$/, an: /^[A-Za-z0-9 ]*$/, ans: /^[\x20-\x7e]*$/ }

export function encodeIso(msg: IsoMessage): string {
  if (!/^\d{4}$/.test(msg.mti)) throw new IsoError('MTI must be 4 digits.')
  const numbers = Object.keys(msg.fields).map(Number).sort((a, b) => a - b)
  const bits = new Array(numbers.some(n => n > 64) ? 128 : 64).fill(0)
  if (bits.length === 128) bits[0] = 1
  let body = ''
  for (const n of numbers) {
    const spec = FIELDS[n]
    if (!spec) throw new IsoError(`Field ${n} is not supported.`)
    let v = msg.fields[n]
    if (!PATTERN[spec.kind].test(v)) throw new IsoError(`Field ${n} (${spec.name}) has characters it cannot carry.`)
    if (spec.variable) {
      if (v.length > spec.length) throw new IsoError(`Field ${n} is longer than ${spec.length}.`)
      body += String(v.length).padStart(spec.variable, '0') + v
    } else {
      if (v.length > spec.length) throw new IsoError(`Field ${n} is longer than ${spec.length}.`)
      v = spec.kind === 'n' ? v.padStart(spec.length, '0') : v.padEnd(spec.length, ' ')
      body += v
    }
    bits[n - 1] = 1
  }
  let bitmap = ''
  for (let i = 0; i < bits.length; i += 4) bitmap += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16).toUpperCase()
  return msg.mti + bitmap + body
}

/** Decode, refusing card data fields, unknown fields, bad lengths and trailing bytes. */
export function decodeIso(raw: string, maxLength = 4096): IsoMessage {
  if (raw.length > maxLength) throw new IsoError('Message too long.')
  if (!/^[\x20-\x7e]*$/.test(raw)) throw new IsoError('Message must be printable ASCII.')
  const mti = raw.slice(0, 4)
  if (!/^\d{4}$/.test(mti)) throw new IsoError('Invalid MTI.')
  let pos = 4
  const hex = (len: number) => { const h = raw.slice(pos, pos + len); if (!/^[0-9A-Fa-f]+$/.test(h) || h.length !== len) throw new IsoError('Invalid bitmap.'); pos += len; return h }
  let bitmap = hex(16)
  if (parseInt(bitmap[0], 16) & 8) bitmap += hex(16)
  const present: number[] = []
  for (let i = 0; i < bitmap.length; i++) { const nib = parseInt(bitmap[i], 16); for (let b = 0; b < 4; b++) if (nib & (8 >> b)) present.push(i * 4 + b + 1) }
  const fields = present.filter(n => n !== 1)
  const forbidden = fields.filter(n => (FORBIDDEN_FIELDS as readonly number[]).includes(n))
  if (forbidden.length) throw new IsoError(`Card data fields are not accepted (${forbidden.join(', ')}). Send the processor token in field 48.`)
  const out: Record<number, string> = {}
  for (const n of fields) {
    const spec = FIELDS[n]
    if (!spec) throw new IsoError(`Field ${n} is not supported.`)
    let len = spec.length
    if (spec.variable) {
      const l = raw.slice(pos, pos + spec.variable)
      if (!/^\d+$/.test(l) || l.length !== spec.variable) throw new IsoError(`Field ${n}: invalid length.`)
      len = Number(l); pos += spec.variable
      if (len > spec.length) throw new IsoError(`Field ${n} is longer than ${spec.length}.`)
    }
    const v = raw.slice(pos, pos + len)
    if (v.length !== len) throw new IsoError(`Field ${n} is cut short.`)
    if (!PATTERN[spec.kind].test(v)) throw new IsoError(`Field ${n} (${spec.name}) has invalid characters.`)
    out[n] = spec.variable || spec.kind === 'n' ? v : v.replace(/ +$/, '')
    pos += len
  }
  if (pos !== raw.length) throw new IsoError('Unexpected data after the last field.')
  return { mti, fields: out }
}

/** TLV in field 48: tag (2 letters/digits), length (3 digits), value. */
export function readTlv(s: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  let p = 0
  while (s && p < s.length) {
    const tag = s.slice(p, p + 2), len = Number(s.slice(p + 2, p + 5))
    if (!/^[A-Z0-9]{2}$/.test(tag) || !/^\d{3}$/.test(s.slice(p + 2, p + 5)) || p + 5 + len > s.length) throw new IsoError('Field 48 is not valid TLV.')
    out[tag] = s.slice(p + 5, p + 5 + len); p += 5 + len
  }
  return out
}
export const writeTlv = (tags: Record<string, string>) => Object.entries(tags).map(([t, v]) => `${t}${String(v.length).padStart(3, '0')}${v}`).join('')

// ---------------------------------------------------------------------------------------------------------------------
// Mapping to the normalised card operations.
// ---------------------------------------------------------------------------------------------------------------------
export const CURRENCY_NUMERIC: Record<string, string> = { '967': 'ZMW', '710': 'ZAR', '840': 'USD', '978': 'EUR', '826': 'GBP', '756': 'CHF', '072': 'BWP', '454': 'MWK', '516': 'NAD', '834': 'TZS', '800': 'UGX', '404': 'KES' }
export const numericCurrency = (alpha: string) => Object.entries(CURRENCY_NUMERIC).find(([, a]) => a === alpha)?.[0]

export type IsoOperation =
  | { operation: 'authorize'; data: { networkReference: string; cardToken: string; amount: number; currency: string; merchant: { name: string; category?: string; country: string }; channel: 'pos' | 'contactless' | 'online' | 'atm' } }
  | { operation: 'capture'; data: { networkReference: string; amount: number } }
  | { operation: 'reverse'; data: { networkReference: string } }
  | { operation: 'refund'; data: { networkReference: string; originalReference: string; amount: number } }
  | { operation: 'echo' }

/** The reference of a message: acquirer id and retrieval reference number, which together identify it at the network. */
export const referenceOf = (f: Record<number, string>) => `${(f[32] ?? '').replace(/^0+/, '') || '0'}:${(f[37] ?? '').trim()}`
const channelOf = (processing: string, entry: string | undefined): 'pos' | 'contactless' | 'online' | 'atm' => {
  if (processing.startsWith('01')) return 'atm'
  const mode = (entry ?? '').slice(0, 2)
  return mode === '07' || mode === '91' ? 'contactless' : mode === '81' || mode === '01' ? 'online' : 'pos'
}

/**
 * Turn a decoded request into a normalised operation:
 * - 0100 authorisation request (processing 00 purchase, 01 cash) → authorize
 * - 0220 financial advice (completion of an approved authorisation) → capture
 * - 0400 / 0420 reversal request / advice → reverse
 * - 0200 with processing 20 (refund) → refund; field 48 tag OR names the original purchase
 * - 0800 network management (70 = 301 echo) → answered here
 */
export function toOperation(msg: IsoMessage): IsoOperation {
  const f = msg.fields
  if (msg.mti === '0800') { if (f[70] === '301') return { operation: 'echo' }; throw new IsoError('Only echo network management (301) is supported.') }
  const need = (...ns: number[]) => { for (const n of ns) if (f[n] === undefined || f[n] === '') throw new IsoError(`Field ${n} (${FIELDS[n].name}) is required.`) }
  need(3, 11, 32, 37)
  const networkReference = referenceOf(f)
  if (!/^[A-Za-z0-9._:-]{6,64}$/.test(networkReference)) throw new IsoError('Fields 32 and 37 do not form a valid reference.')
  const processing = f[3]
  const amount = () => { need(4); const n = Number(f[4]); if (!Number.isSafeInteger(n) || n <= 0) throw new IsoError('Field 4 must be a positive amount.'); return n }
  if (msg.mti === '0100') {
    need(4, 43, 48, 49)
    if (!processing.startsWith('00') && !processing.startsWith('01')) throw new IsoError('Processing code must be a purchase (00) or cash (01).')
    const token = readTlv(f[48]).TK
    if (!token) throw new IsoError('Field 48 must carry the processor token (tag TK).')
    const currency = CURRENCY_NUMERIC[f[49]]
    if (!currency) throw new IsoError('Field 49: unsupported currency.')
    const loc = f[43].padEnd(40, ' ')
    const country = loc.slice(38, 40).trim().toUpperCase()
    return { operation: 'authorize', data: { networkReference, cardToken: token, amount: amount(), currency, merchant: { name: loc.slice(0, 25).trim() || 'Unknown merchant', ...(f[18] ? { category: f[18] } : {}), country }, channel: channelOf(processing, f[22]) } }
  }
  if (msg.mti === '0220') return { operation: 'capture', data: { networkReference, amount: amount() } }
  if (msg.mti === '0400' || msg.mti === '0420') return { operation: 'reverse', data: { networkReference } }
  if (msg.mti === '0200' && processing.startsWith('20')) {
    // The refund has its own retrieval reference (37); the purchase it refunds is named by its retrieval reference in
    // field 48, tag OR, at the same acquirer (32). The network contract may fix another convention: change it here.
    const or = (readTlv(f[48]).OR ?? '').trim()
    if (!/^[A-Za-z0-9]{1,12}$/.test(or)) throw new IsoError('Field 48 must name the original purchase (tag OR, its retrieval reference).')
    return { operation: 'refund', data: { networkReference, originalReference: referenceOf({ 32: f[32], 37: or }), amount: amount() } }
  }
  throw new IsoError(`Message type ${msg.mti} with processing code ${processing} is not supported.`)
}

/** ISO response codes for Manshya outcomes. */
export const RESPONSE_CODES: Record<string, string> = {
  approved: '00', invalid_request: '30', unknown_card: '14', card_not_active: '62', account_not_active: '78', currency_not_supported: '57',
  atm_not_supported: '57', online_disabled: '57', contactless_disabled: '57', international_disabled: '57', daily_limit: '61',
  insufficient_funds: '51', service_paused: '91', kyc_limit: '61', compliance_review: '05', authorization_expired: '25', format_error: '30', system_error: '96',
}
export const responseMti = (mti: string) => mti.slice(0, 2) + String(Number(mti[2]) + 1) + mti[3]

/** The response to a request: echoes the identifying fields, sets 39 (and 38 when approved). */
export function buildResponse(req: IsoMessage, code: string, authId?: string): IsoMessage {
  const keep = [3, 4, 7, 11, 12, 13, 32, 37, 41, 42, 49, 70, 90]
  const fields: Record<number, string> = {}
  for (const n of keep) if (req.fields[n] !== undefined) fields[n] = req.fields[n]
  fields[39] = RESPONSE_CODES[code] ?? (/^[0-9A-Z]{2}$/.test(code) ? code : '05')
  if (fields[39] === '00' && authId) fields[38] = authId.replace(/[^A-Za-z0-9]/g, '').slice(-6).padStart(6, '0').toUpperCase()
  return { mti: responseMti(req.mti), fields }
}
