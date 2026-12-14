import { createPrivateKey, randomUUID, X509Certificate, type KeyObject } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { authorizationHeader } from './oauth1'
import { decryptJwe, encryptJwe } from './jwe'

/**
 * Mastercard Processing Debit API client, SANDBOX ONLY.
 *
 * The API has one operation: set the STIP (Stand-In Processing) balance of an account contract, the available balance
 * Mastercard Processing uses to decide card authorisations while the issuer's own systems cannot answer.
 *
 * This client only ever talks to the sandbox (mock responses, no real money or cards). It is refused when NODE_ENV is
 * production, so it never sends a real customer's data to a test environment. Production use needs a signed Mastercard
 * Processing contract, production keys and account contracts from onboarding, and is a separate, reviewed change.
 *
 * Configuration (environment variables; key material is never in code, logs or responses):
 *   MASTERCARD_PROCESSING=sandbox
 *   MASTERCARD_CONSUMER_KEY             the project's consumer key
 *   MASTERCARD_SIGNING_KEY[_FILE]       signing private key, PEM (from the signing .p12)
 *   MASTERCARD_ENCRYPTION_CERT[_FILE]   client encryption certificate, PEM (public)
 *   MASTERCARD_DECRYPTION_KEY[_FILE]    optional: Mastercard encryption private key, PEM, to read encrypted responses
 * scripts/mastercard-sandbox-keys.sh turns the downloaded credentials into these PEM files under .mastercard/.
 */
export const SANDBOX_BASE_URL = 'https://sandbox.api.mastercard.com/global-processing/debit'

export type ProcessingConfig = { consumerKey: string; signingKey: KeyObject; encryptionCert: X509Certificate; decryptionKey?: KeyObject }
export type StipResult = { ok: true; status: 204; correlationId: string | null } | { ok: false; status: number; reasonCode: string; description: string; correlationId: string | null }

class ConfigError extends Error {}

function pem(name: string, env: NodeJS.ProcessEnv): string | undefined {
  const inline = env[name]?.trim()
  if (inline) return inline.replace(/\\n/g, '\n')
  const file = env[`${name}_FILE`]?.trim()
  if (file) { try { return readFileSync(file, 'utf8') } catch { throw new ConfigError(`${name}_FILE cannot be read.`) } }
  return undefined
}

/** The sandbox configuration, or why it is not available. Never returns or logs key material. */
export function sandboxConfig(env: NodeJS.ProcessEnv = process.env): { ok: true; config: ProcessingConfig } | { ok: false; reason: string } {
  if ((env.MASTERCARD_PROCESSING ?? '').trim().toLowerCase() !== 'sandbox') return { ok: false, reason: 'MASTERCARD_PROCESSING is not set to sandbox.' }
  if (env.NODE_ENV === 'production') return { ok: false, reason: 'The Mastercard Processing sandbox client is refused in production.' }
  try {
    const consumerKey = env.MASTERCARD_CONSUMER_KEY?.trim()
    if (!consumerKey) return { ok: false, reason: 'MASTERCARD_CONSUMER_KEY is not set.' }
    const signing = pem('MASTERCARD_SIGNING_KEY', env), cert = pem('MASTERCARD_ENCRYPTION_CERT', env), decryption = pem('MASTERCARD_DECRYPTION_KEY', env)
    if (!signing) return { ok: false, reason: 'MASTERCARD_SIGNING_KEY is not set.' }
    if (!cert) return { ok: false, reason: 'MASTERCARD_ENCRYPTION_CERT is not set.' }
    let signingKey: KeyObject, encryptionCert: X509Certificate, decryptionKey: KeyObject | undefined
    try { signingKey = createPrivateKey(signing) } catch { return { ok: false, reason: 'MASTERCARD_SIGNING_KEY is not a valid private key (PEM).' } }
    if (signingKey.asymmetricKeyType !== 'rsa') return { ok: false, reason: 'MASTERCARD_SIGNING_KEY must be an RSA key.' }
    try { encryptionCert = new X509Certificate(cert) } catch { return { ok: false, reason: 'MASTERCARD_ENCRYPTION_CERT is not a valid certificate (PEM).' } }
    if (new Date(encryptionCert.validTo).getTime() < Date.now()) return { ok: false, reason: 'MASTERCARD_ENCRYPTION_CERT has expired.' }
    if (decryption) { try { decryptionKey = createPrivateKey(decryption) } catch { return { ok: false, reason: 'MASTERCARD_DECRYPTION_KEY is not a valid private key (PEM).' } } }
    return { ok: true, config: { consumerKey, signingKey, encryptionCert, decryptionKey } }
  } catch (e) { return { ok: false, reason: e instanceof ConfigError ? e.message : 'Mastercard configuration could not be read.' } }
}

/** Kwacha in ngwee to the API's decimal amount (2 decimals, dot separator). */
export const toApiAmount = (ngwee: number) => {
  if (!Number.isSafeInteger(ngwee)) throw new Error('Amount must be a whole number of ngwee.')
  return Number((ngwee / 100).toFixed(2))
}

/**
 * Set the STIP balance of a sandbox account contract. The request body is encrypted (JWE) and signed (OAuth 1.0a).
 * Errors come back as Mastercard's reason code and description only; nothing secret is included.
 */
export async function updateStipBalance(config: ProcessingConfig, input: { accountContractId: number; balanceNgwee: number; currency?: string; lastAuthorizationId?: string; referenceDate?: Date }, fetchImpl: typeof fetch = fetch): Promise<StipResult> {
  if (!Number.isSafeInteger(input.accountContractId) || input.accountContractId < 1 || input.accountContractId > 999_999_999_999_999_999) throw new Error('Invalid account contract id.')
  const currency = input.currency ?? 'ZMW'
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Invalid currency.')
  if (input.lastAuthorizationId !== undefined && input.lastAuthorizationId.length > 32) throw new Error('Invalid last authorization id.')
  const payload: Record<string, unknown> = { balanceAmount: toApiAmount(input.balanceNgwee), balanceCurrency: currency }
  if (input.lastAuthorizationId) payload.lastAuthorizationId = input.lastAuthorizationId
  if (input.referenceDate) payload.referenceDate = input.referenceDate.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const body = JSON.stringify({ encryptedValue: encryptJwe(JSON.stringify(payload), config.encryptionCert) })
  const uri = `${SANDBOX_BASE_URL}/accounts/${input.accountContractId}/stip-balance`
  const correlation = randomUUID()
  const res = await fetchImpl(uri, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json;charset=utf-8', Accept: 'application/json', Authorization: authorizationHeader({ uri, method: 'PUT', body, consumerKey: config.consumerKey, signingKey: config.signingKey }), 'Correlation-ID': correlation },
    body,
    signal: AbortSignal.timeout(15_000),
  })
  const correlationId = res.headers.get('x-mc-correlation-id') ?? res.headers.get('correlation-id')
  if (res.status === 204) return { ok: true, status: 204, correlationId }
  let reasonCode = 'UNKNOWN', description = `HTTP ${res.status}`
  try {
    let json = await res.json() as Record<string, unknown>
    if (typeof json.encryptedValue === 'string' && config.decryptionKey) json = JSON.parse(decryptJwe(json.encryptedValue, config.decryptionKey))
    const errors = (json as { Errors?: { Error?: { ReasonCode?: string; Description?: string }[] } }).Errors?.Error
    const [first] = Array.isArray(errors) ? errors : []
    if (first && typeof first.ReasonCode === 'string') reasonCode = first.ReasonCode.slice(0, 200)
    if (first && typeof first.Description === 'string') description = first.Description.slice(0, 500)
  } catch { /* not a readable error body */ }
  return { ok: false, status: res.status, reasonCode, description, correlationId }
}
