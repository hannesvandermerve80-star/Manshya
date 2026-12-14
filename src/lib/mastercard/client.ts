import { createPrivateKey, randomUUID, X509Certificate, type KeyObject } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { authorizationHeader } from './oauth1'
import { decryptJwe, encryptJwe } from './jwe'

/**
 * Mastercard Processing API client, SANDBOX ONLY.
 *
 * Mastercard Processing is Manshya's card issuer processor: Core creates clients, account contracts and card contracts
 * (issues cards) and manages their status; Debit keeps the stand-in (STIP) balance. Every request is signed with OAuth
 * 1.0a and its body encrypted with JWE; responses are decrypted with the service's Mastercard encryption key.
 *
 * This client only talks to the sandbox (mock responses: no real cards, money or customer data leave Manshya) and is
 * refused when NODE_ENV is production. Live issuing needs a signed Mastercard Processing contract, production keys and
 * the product codes from onboarding, and is a separate, reviewed change.
 *
 * Configuration (environment variables; key material is never in code, logs or responses):
 *   MASTERCARD_PROCESSING=sandbox
 *   MASTERCARD_CONSUMER_KEY                         the project's consumer key
 *   MASTERCARD_SIGNING_KEY[_FILE]                   request signing private key, PEM
 *   MASTERCARD_<SERVICE>_ENCRYPTION_CERT[_FILE]     client encryption certificate, PEM (public), per service
 *   MASTERCARD_<SERVICE>_DECRYPTION_KEY[_FILE]      Mastercard encryption private key, PEM, per service
 * where SERVICE is CORE or DEBIT. scripts/mastercard-sandbox-keys.sh writes these from the credentials download.
 */
export const services = { core: 'core', debit: 'debit' } as const
export type Service = keyof typeof services
export const sandboxBaseUrl = (service: Service) => `https://sandbox.api.mastercard.com/global-processing/${services[service]}`

export type ServiceKeys = { encryptionCert: X509Certificate; decryptionKey?: KeyObject }
export type ProcessingConfig = { consumerKey: string; signingKey: KeyObject; services: Partial<Record<Service, ServiceKeys>> }
export type ApiError = { status: number; reasonCode: string; description: string; correlationId: string | null }
export type ApiResult<T> = ({ ok: true; status: number; data: T; location: string | null; correlationId: string | null }) | ({ ok: false } & ApiError)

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
    const signing = pem('MASTERCARD_SIGNING_KEY', env)
    if (!signing) return { ok: false, reason: 'MASTERCARD_SIGNING_KEY is not set.' }
    let signingKey: KeyObject
    try { signingKey = createPrivateKey(signing) } catch { return { ok: false, reason: 'MASTERCARD_SIGNING_KEY is not a valid private key (PEM).' } }
    if (signingKey.asymmetricKeyType !== 'rsa') return { ok: false, reason: 'MASTERCARD_SIGNING_KEY must be an RSA key.' }
    const keys: Partial<Record<Service, ServiceKeys>> = {}
    for (const service of Object.keys(services) as Service[]) {
      const prefix = `MASTERCARD_${service.toUpperCase()}`
      const cert = pem(`${prefix}_ENCRYPTION_CERT`, env), decryption = pem(`${prefix}_DECRYPTION_KEY`, env)
      if (!cert) continue
      let encryptionCert: X509Certificate, decryptionKey: KeyObject | undefined
      try { encryptionCert = new X509Certificate(cert) } catch { return { ok: false, reason: `${prefix}_ENCRYPTION_CERT is not a valid certificate (PEM).` } }
      if (new Date(encryptionCert.validTo).getTime() < Date.now()) return { ok: false, reason: `${prefix}_ENCRYPTION_CERT has expired.` }
      if (decryption) { try { decryptionKey = createPrivateKey(decryption) } catch { return { ok: false, reason: `${prefix}_DECRYPTION_KEY is not a valid private key (PEM).` } } }
      keys[service] = { encryptionCert, decryptionKey }
    }
    if (!Object.keys(keys).length) return { ok: false, reason: 'No Mastercard service is configured (MASTERCARD_CORE_ENCRYPTION_CERT or MASTERCARD_DEBIT_ENCRYPTION_CERT).' }
    return { ok: true, config: { consumerKey, signingKey, services: keys } }
  } catch (e) { return { ok: false, reason: e instanceof ConfigError ? e.message : 'Mastercard configuration could not be read.' } }
}

let fetcher: typeof fetch = (...args) => fetch(...args)
/** Tests replace the network with a fake; nothing else calls this. */
export function setMastercardFetch(f: typeof fetch | null) { fetcher = f ?? ((...args) => fetch(...args)) }

/** Kwacha in ngwee to the API's decimal amount (2 decimals, dot separator). */
export const toApiAmount = (ngwee: number) => {
  if (!Number.isSafeInteger(ngwee)) throw new Error('Amount must be a whole number of ngwee.')
  return Number((ngwee / 100).toFixed(2))
}

/**
 * One signed request. A JSON body is encrypted as {"encryptedValue": JWE}; an encrypted response is decrypted with the
 * service's key. Errors carry only Mastercard's reason code and description.
 */
export async function mastercardRequest<T>(config: ProcessingConfig, service: Service, req: { method: 'GET' | 'POST' | 'PUT' | 'PATCH'; path: string; body?: unknown; idempotencyKey?: string; headers?: Record<string, string> }): Promise<ApiResult<T>> {
  const keys = config.services[service]
  if (!keys) return { ok: false, status: 0, reasonCode: 'NOT_CONFIGURED', description: `The ${service} service keys are not configured.`, correlationId: null }
  if (!req.path.startsWith('/') || req.path.includes('..')) throw new Error('Invalid path.')
  const uri = `${sandboxBaseUrl(service)}${req.path}`
  const body = req.body === undefined ? '' : JSON.stringify({ encryptedValue: encryptJwe(JSON.stringify(req.body), keys.encryptionCert) })
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: authorizationHeader({ uri, method: req.method, body, consumerKey: config.consumerKey, signingKey: config.signingKey }),
    'Correlation-ID': randomUUID(),
    ...(req.body === undefined ? {} : { 'Content-Type': req.method === 'PATCH' ? 'application/merge-patch+json;charset=utf-8' : 'application/json;charset=utf-8' }),
    ...(req.idempotencyKey ? { 'Idempotency-Key': req.idempotencyKey } : {}),
    ...req.headers,
  }
  const res = await fetcher(uri, { method: req.method, headers, ...(req.body === undefined ? {} : { body }), signal: AbortSignal.timeout(20_000) })
  const correlationId = res.headers.get('x-mc-correlation-id') ?? res.headers.get('correlation-id')
  let json: unknown = null
  const text = res.status === 204 ? '' : await res.text()
  if (text) {
    try {
      json = JSON.parse(text)
      const enc = (json as { encryptedValue?: unknown }).encryptedValue
      if (typeof enc === 'string') {
        if (!keys.decryptionKey) return { ok: false, status: res.status, reasonCode: 'CANNOT_DECRYPT', description: `The ${service} response is encrypted and no decryption key is configured.`, correlationId }
        json = JSON.parse(decryptJwe(enc, keys.decryptionKey))
      }
    } catch { json = null }
  }
  if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, data: json as T, location: res.headers.get('location'), correlationId }
  let reasonCode = 'UNKNOWN', description = `HTTP ${res.status}`
  const errors = (json as { Errors?: { Error?: { ReasonCode?: unknown; Description?: unknown }[] } } | null)?.Errors?.Error
  const [first] = Array.isArray(errors) ? errors : []
  if (first && typeof first.ReasonCode === 'string') reasonCode = first.ReasonCode.slice(0, 200)
  if (first && typeof first.Description === 'string') description = first.Description.slice(0, 500)
  return { ok: false, status: res.status, reasonCode, description, correlationId }
}
