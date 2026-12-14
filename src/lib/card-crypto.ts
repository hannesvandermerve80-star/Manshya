/**
 * Card data cryptography that runs on the cardholder's device (and in tests). Manshya's server never sees a card
 * number, CVC2 or PIN in clear: Mastercard Processing encrypts them to a one-time RSA key made here, and a new PIN is
 * encrypted here to Mastercard Processing's PIN key before it is sent.
 *
 * Mastercard Processing uses RSA/ECB/PKCS1Padding (PKCS #1 v1.5) and DESede/CBC/NoPadding with a zero IV. WebCrypto
 * offers neither, so the key pair comes from WebCrypto (exportable, never stored) and the RSA and TDES operations are
 * done with BigInt and a small DES implementation. Nothing here keeps state: keys live only for one request.
 */

const subtle = () => {
  const s = globalThis.crypto?.subtle
  if (!s) throw new Error('This device cannot protect card details.')
  return s
}

export const toHex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
export function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 || !/^[0-9a-fA-F]*$/.test(hex)) throw new Error('Not hexadecimal.')
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}
const b64uToBig = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='))
  let hex = ''
  for (let i = 0; i < bin.length; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, '0')
  return BigInt(`0x${hex || '0'}`)
}
const bigToBytes = (n: bigint, len: number) => fromHex(n.toString(16).padStart(len * 2, '0'))
const bytesToBig = (b: Uint8Array) => BigInt(`0x${toHex(b) || '0'}`)
function modPow(base: bigint, exp: bigint, mod: bigint) {
  let r = 1n, b = base % mod, e = exp
  while (e > 0n) { if (e & 1n) r = (r * b) % mod; b = (b * b) % mod; e >>= 1n }
  return r
}
const randomBytes = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n))

type RsaPrivate = { n: bigint; p: bigint; q: bigint; dp: bigint; dq: bigint; qi: bigint; size: number }
export type DeviceKey = { publicKeyHex: string; decrypt(hex: string): Uint8Array }

/** A one-time RSA-2048 key pair. publicKeyHex is the X.509 DER key, hex in capitals (the Customer-Public-Rsa-Key header). */
export async function deviceKey(): Promise<DeviceKey> {
  const pair = await subtle().generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt'])
  const spki = new Uint8Array(await subtle().exportKey('spki', pair.publicKey))
  const jwk = await subtle().exportKey('jwk', pair.privateKey)
  const k: RsaPrivate = { n: b64uToBig(jwk.n!), p: b64uToBig(jwk.p!), q: b64uToBig(jwk.q!), dp: b64uToBig(jwk.dp!), dq: b64uToBig(jwk.dq!), qi: b64uToBig(jwk.qi!), size: 256 }
  return { publicKeyHex: toHex(spki).toUpperCase(), decrypt: (hex: string) => rsaPkcs1Decrypt(k, fromHex(hex)) }
}

/** RSA PKCS #1 v1.5 decryption (CRT). Throws on bad padding without saying why. */
export function rsaPkcs1Decrypt(k: RsaPrivate, c: Uint8Array): Uint8Array {
  if (c.length !== k.size) throw new Error('Could not decrypt.')
  const x = bytesToBig(c)
  if (x >= k.n) throw new Error('Could not decrypt.')
  const m1 = modPow(x, k.dp, k.p), m2 = modPow(x, k.dq, k.q)
  const h = (((m1 - m2) % k.p + k.p) * k.qi) % k.p
  const em = bigToBytes(m2 + h * k.q, k.size)
  if (em[0] !== 0 || em[1] !== 2) throw new Error('Could not decrypt.')
  let i = 2
  while (i < em.length && em[i] !== 0) i++
  if (i < 10 || i >= em.length) throw new Error('Could not decrypt.')
  return em.slice(i + 1)
}

/** RSA PKCS #1 v1.5 encryption to an X.509 DER public key given in hex. Returns lowercase hex. */
export async function rsaPkcs1Encrypt(publicKeyHex: string, message: Uint8Array): Promise<string> {
  const key = await subtle().importKey('spki', fromHex(publicKeyHex), { name: 'RSA-OAEP', hash: 'SHA-256' }, true, ['encrypt'])
  const jwk = await subtle().exportKey('jwk', key)
  const n = b64uToBig(jwk.n!), e = b64uToBig(jwk.e!)
  const size = Math.ceil(n.toString(16).length / 2)
  if (size < 256 || message.length > size - 11) throw new Error('Unusable key.')
  const ps: number[] = []
  while (ps.length < size - 3 - message.length) for (const b of randomBytes(32)) if (b !== 0 && ps.length < size - 3 - message.length) ps.push(b)
  const em = new Uint8Array(size)
  em[1] = 2; em.set(ps, 2); em.set(message, 3 + ps.length)
  return toHex(bigToBytes(modPow(bytesToBig(em), e, n), size))
}

// --- DES / TDES (decrypt, CBC, zero IV) ------------------------------------------------------------------------------
const PC1 = [57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36, 63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4]
const PC2 = [14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32]
const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1]
const IP = [58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8, 57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3, 61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7]
const FP = [40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31, 38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29, 36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27, 34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25]
const E = [32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1]
const P = [16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25]
const S = [
  [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8, 4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5, 0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
  [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1, 13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
  [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9, 10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
  [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6, 4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
  [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8, 9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
  [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6, 1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
  [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2, 7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
]
const bitsOf = (b: Uint8Array) => Array.from({ length: b.length * 8 }, (_, i) => (b[i >> 3] >> (7 - (i & 7))) & 1)
const permute = (bits: number[], table: number[]) => table.map(i => bits[i - 1])
const bytesOf = (bits: number[]) => Uint8Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0))
function subkeys(key: Uint8Array) {
  let cd = permute(bitsOf(key), PC1)
  let c = cd.slice(0, 28), d = cd.slice(28)
  return SHIFTS.map(s => { c = [...c.slice(s), ...c.slice(0, s)]; d = [...d.slice(s), ...d.slice(0, s)]; cd = [...c, ...d]; return permute(cd, PC2) })
}
function desBlock(block: Uint8Array, keys: number[][]) {
  const bits = permute(bitsOf(block), IP)
  let l = bits.slice(0, 32), r = bits.slice(32)
  for (const k of keys) {
    const x = permute(r, E).map((b, i) => b ^ k[i])
    const out: number[] = []
    for (let s = 0; s < 8; s++) {
      const six = x.slice(s * 6, s * 6 + 6)
      const v = S[s][((six[0] << 1) | six[5]) * 16 + ((six[1] << 3) | (six[2] << 2) | (six[3] << 1) | six[4])]
      out.push((v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1)
    }
    const f = permute(out, P)
    ;[l, r] = [r, l.map((b, i) => b ^ f[i])]
  }
  return bytesOf(permute([...r, ...l], FP))
}
/** DESede/CBC/NoPadding decryption with a zero IV. A 16-byte key is used as K1 K2 K1. */
export function tdesCbcDecrypt(key: Uint8Array, data: Uint8Array): Uint8Array {
  if (key.length !== 16 && key.length !== 24) throw new Error('Unusable key.')
  if (data.length === 0 || data.length % 8) throw new Error('Could not decrypt.')
  const k1 = subkeys(key.slice(0, 8)), k2 = subkeys(key.slice(8, 16)), k3 = subkeys(key.length === 24 ? key.slice(16, 24) : key.slice(0, 8))
  const out = new Uint8Array(data.length)
  let prev = new Uint8Array(8)
  for (let i = 0; i < data.length; i += 8) {
    const c = data.slice(i, i + 8)
    // EDE decryption: D(K1, E(K2, D(K3, c)))
    const p = desBlock(desBlock(desBlock(c, [...k3].reverse()), k2), [...k1].reverse())
    for (let j = 0; j < 8; j++) out[i + j] = p[j] ^ prev[j]
    prev = c
  }
  return out
}

// --- Mastercard Processing formats ----------------------------------------------------------------------------------
const ascii = (b: Uint8Array) => String.fromCharCode(...b)
/** The card number from its decrypted bytes: the bytes are the number's digits as text. */
export function panFrom(bytes: Uint8Array): string {
  const s = ascii(bytes).trim()
  if (/^\d{12,19}$/.test(s)) return s
  const h = toHex(bytes)
  if (/^\d{12,19}f?$/i.test(h)) return h.replace(/f$/i, '')
  throw new Error('Could not read the card number.')
}
/** The CVC2 from its decrypted bytes. */
export function cvcFrom(bytes: Uint8Array): string {
  const s = ascii(bytes).trim()
  if (/^\d{3,4}$/.test(s)) return s
  const h = toHex(bytes)
  if (/^\d{3,4}f*$/i.test(h)) return h.replace(/f+$/i, '')
  throw new Error('Could not read the security code.')
}
/** The ZPK from its decrypted key block: a TLV whose length (in bytes) is the 4th byte, followed by the key. */
export function zpkFrom(block: Uint8Array): Uint8Array {
  const len = block[3]
  if ((len !== 16 && len !== 24) || block.length < 4 + len) throw new Error('Unusable key.')
  return block.slice(4, 4 + len)
}
/** The PIN from a clear ISO 9564 format 0 PIN block and the card number. */
export function pinFromIso0(clearBlock: Uint8Array, pan: string): string {
  if (clearBlock.length !== 8 || !/^\d{13,19}$/.test(pan)) throw new Error('Could not read the PIN.')
  const panBlock = fromHex(`0000${pan.slice(-13, -1)}`)
  const x = toHex(clearBlock.map((b, i) => b ^ panBlock[i]))
  const len = parseInt(x[1], 16)
  if (x[0] !== '0' || len < 4 || len > 12) throw new Error('Could not read the PIN.')
  const pin = x.slice(2, 2 + len)
  if (!/^\d+$/.test(pin) || !/^f*$/i.test(x.slice(2 + len))) throw new Error('Could not read the PIN.')
  return pin
}
/** An ISO 9564 format 1 PIN block (no card number needed): 1, length, PIN, random padding. */
export function iso1PinBlock(pin: string): Uint8Array {
  if (!/^\d{4,12}$/.test(pin)) throw new Error('A PIN is 4 to 12 digits.')
  const fill = toHex(randomBytes(8))
  return fromHex(`1${pin.length.toString(16)}${pin}${fill}`.slice(0, 16))
}

/** Decrypt card details returned by Mastercard Processing to this device's key. */
export function readCardDetails(key: DeviceKey, data: { encryptedCardContractNumber: string; encryptedCardVerificationCode: string }) {
  return { pan: panFrom(key.decrypt(data.encryptedCardContractNumber)), cvc: cvcFrom(key.decrypt(data.encryptedCardVerificationCode)) }
}
/** Decrypt the PIN returned by Mastercard Processing to this device's key. */
export function readPin(key: DeviceKey, data: { encryptedCardContractNumber: string; encryptedZpk: string; encryptedPinBlock: string }) {
  const pan = panFrom(key.decrypt(data.encryptedCardContractNumber))
  const zpk = zpkFrom(key.decrypt(data.encryptedZpk))
  return pinFromIso0(tdesCbcDecrypt(zpk, fromHex(data.encryptedPinBlock)), pan)
}
/** Encrypt a new PIN to Mastercard Processing's current PIN key (lowercase hex, as the API expects). */
export async function encryptNewPin(pin: string, publicRsaKeyHex: string) {
  return rsaPkcs1Encrypt(publicRsaKeyHex, iso1PinBlock(pin))
}
