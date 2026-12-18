import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Time-based one-time codes (RFC 6238, SHA-1, 6 digits, 30 seconds), as used by authenticator apps
 * (Google Authenticator, Microsoft Authenticator, Authy, 1Password …). No third-party code.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const STEP_SECONDS = 30

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = ''
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5 }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '')
  let bits = 0, value = 0
  const out: number[] = []
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch)
    if (i === -1) throw new Error('invalid base32')
    value = (value << 5) | i; bits += 5
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8 }
  }
  return Buffer.from(out)
}

export const newTotpSecret = () => base32Encode(randomBytes(20))

/** The code for one 30-second step. */
export function totpAt(secret: string, step: number, digits = 6): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = mac[mac.length - 1] & 15
  const bin = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3]
  return String(bin % 10 ** digits).padStart(digits, '0')
}

export const stepOf = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SECONDS)

/**
 * The step a code matches, allowing one step of clock drift either way, or null. A step at or before `lastStep`
 * (the last code accepted) is refused, so a code cannot be used twice.
 */
export function matchTotp(secret: string, code: string, now = Date.now(), lastStep: number | null = null): number | null {
  if (!/^\d{6}$/.test(code)) return null
  const current = stepOf(now)
  for (const step of [current - 1, current, current + 1]) {
    if (lastStep !== null && step <= lastStep) continue
    const a = Buffer.from(totpAt(secret, step)), b = Buffer.from(code)
    if (timingSafeEqual(a, b)) return step
  }
  return null
}

export function otpauthUri(secret: string, account: string, issuer = 'Manshya back office'): string {
  const label = encodeURIComponent(`${issuer}:${account}`)
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`
}

/** Secrets are stored encrypted (AES-256-GCM) under a key derived from the server secret. */
const TAG_BYTES = 16
function derive(serverSecret: string, purpose: string) {
  if (!serverSecret || serverSecret.length < 16) throw new Error('server secret missing')
  return Buffer.from(hkdfSync('sha256', serverSecret, 'manshya', purpose, 32))
}
const keyFrom = (serverSecret: string) => derive(serverSecret, 'staff-mfa-secret-v1')
export function sealSecret(secret: string, serverSecret: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', keyFrom(serverSecret), iv, { authTagLength: TAG_BYTES })
  const body = Buffer.concat([c.update(secret, 'utf8'), c.final()])
  return `v1.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${body.toString('base64url')}`
}
export function openSecret(sealed: string, serverSecret: string): string {
  const [v, iv, tag, body] = sealed.split('.')
  if (v !== 'v1' || !iv || !tag || !body) throw new Error('sealed secret malformed')
  const authTag = Buffer.from(tag, 'base64url')
  // A shorter tag would weaken GCM's integrity check: insist on the full 16 bytes.
  if (authTag.length !== TAG_BYTES) throw new Error('sealed secret malformed')
  const d = createDecipheriv('aes-256-gcm', keyFrom(serverSecret), Buffer.from(iv, 'base64url'), { authTagLength: TAG_BYTES })
  d.setAuthTag(authTag)
  return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8')
}

/** Ten one-time recovery codes like "7KQ4-M2XP-9WDT"; only their keyed hashes are stored. */
export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(8)).slice(0, 12)
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`
  })
}
export const normaliseRecovery = (code: string) => code.toUpperCase().replace(/[^A-Z2-7]/g, '')
/**
 * Recovery codes are random (60 bits), not chosen by people, so a keyed MAC is the right protection (a slow password
 * hash adds nothing): HMAC-SHA-256 under a key of its own, derived from the server secret.
 */
export const recoveryHash = (code: string, serverSecret: string) => createHmac('sha256', derive(serverSecret, 'staff-mfa-recovery-v1')).update(normaliseRecovery(code)).digest('hex')
