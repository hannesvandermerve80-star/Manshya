// A fake Mastercard Processing sandbox for tests: one throwaway key pair stands in for both directions of payload
// encryption, and a handler decrypts each request, records it and answers with an encrypted body.
import { execFileSync } from 'node:child_process'
import { createPrivateKey, generateKeyPairSync, X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function makeKeys() {
  const dir = mkdtempSync(join(tmpdir(), 'mc-test-'))
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=manshya-test'], { stdio: 'ignore' })
    const certPem = readFileSync(join(dir, 'c.pem'), 'utf8'), certKeyPem = readFileSync(join(dir, 'k.pem'), 'utf8')
    const { privateKey: signingKey, publicKey: signingPub } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    return { certPem, certKeyPem, cert: new X509Certificate(certPem), certKey: createPrivateKey(certKeyPem), signingKey, signingPub, signingPem: signingKey.export({ type: 'pkcs8', format: 'pem' }) }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

export const sandboxEnv = keys => ({
  MASTERCARD_PROCESSING: 'sandbox', MASTERCARD_CONSUMER_KEY: 'test-consumer-key', MASTERCARD_SIGNING_KEY: keys.signingPem,
  MASTERCARD_CORE_ENCRYPTION_CERT: keys.certPem, MASTERCARD_CORE_DECRYPTION_KEY: keys.certKeyPem,
  MASTERCARD_DEBIT_ENCRYPTION_CERT: keys.certPem, MASTERCARD_DEBIT_DECRYPTION_KEY: keys.certKeyPem,
  MASTERCARD_ACCOUNT_PRODUCT_CODE: 'STD-DEBCH-EUR', MASTERCARD_CARD_PRODUCT_CODE: 'STD-MCDEBVF-EUR',
})

/** routes: (method, path, body) => { status, body?, location? } | undefined (404). Returns { fetch, calls }. */
export function fakeMastercard({ encryptJwe, decryptJwe }, keys, routes) {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url)
    const raw = init.body ? JSON.parse(init.body) : undefined
    const body = raw?.encryptedValue ? JSON.parse(decryptJwe(raw.encryptedValue, keys.certKey)) : raw
    calls.push({ method: init.method, path: u.pathname, body, headers: init.headers })
    const r = routes(init.method, u.pathname, body) ?? { status: 404, body: { Errors: { Error: [{ ReasonCode: 'NOT_FOUND', Description: 'No route.' }] } } }
    const headers = new Headers({ 'X-MC-Correlation-ID': `corr-${calls.length}`, ...(r.location ? { Location: r.location } : {}) })
    if (r.status === 204 || r.body === undefined) return new Response(null, { status: r.status, headers })
    return new Response(JSON.stringify({ encryptedValue: encryptJwe(JSON.stringify(r.body), keys.cert) }), { status: r.status, headers })
  }
  return { fetch: fetchImpl, calls }
}

/** The documented sandbox flow: ids 40000 / 60001 / 70001, masked PAN and YYMM expiry; 10001 is "not found". */
export const sandboxRoutes = (method, path) => {
  if (method === 'POST' && path.endsWith('/clients')) return { status: 201, body: { clientId: 40000 }, location: '/clients/40000' }
  if (method === 'POST' && path.endsWith('/accounts')) return { status: 201, body: { accountContractId: 60001 } }
  if (method === 'POST' && path.endsWith('/cards')) return { status: 201, body: {}, location: '/cards/70001' }
  if (method === 'GET' && path.endsWith('/cards/70001')) return { status: 200, body: { cardContractId: 70001, accountContractId: 60001, cardholderId: 40000, cardContractNumber: '535584______5330', cardExpiryDate: '3004' } }
  if (method === 'PUT' && /\/cards\/70001\/(status|active)$/.test(path)) return { status: 204 }
  if (/\/10001(\/|$)/.test(path)) return { status: 404, body: { Errors: { Error: [{ ReasonCode: 'CARD_CONTRACT_DOES_NOT_EXIST', Description: 'Card contract with id 10001 not found.' }] } } }
  if (method === 'PUT' && path.endsWith('/stip-balance')) return { status: 204 }
}
