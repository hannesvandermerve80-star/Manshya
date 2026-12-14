// A fake Mastercard Processing sandbox for tests: one throwaway key pair stands in for both directions of payload
// encryption, and a handler decrypts each request, records it and answers with an encrypted body.
import { execFileSync } from 'node:child_process'
import * as nodeCrypto from 'node:crypto'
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
    const r = routes(init.method, u.pathname, body, new Headers(init.headers), u.searchParams) ?? { status: 404, body: { Errors: { Error: [{ ReasonCode: 'NOT_FOUND', Description: 'No route.' }] } } }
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

/**
 * Cardholder services of the sandbox card 70001: card number, CVC2, ZPK and PIN come back encrypted to the
 * Customer-Public-Rsa-Key (PKCS #1 v1.5), the PIN block under a fresh ZPK (TDES-CBC, zero IV, ISO 9564 format 0).
 * Set PIN records the block it received; a physical card needs a PIN first.
 */
export const CARD = { pan: '5355848943515330', cvc: '347', pin: '4205', expiry: '3004' }
export function cardholderRoutes(state = { pinBlocks: [], plastics: 0, pinKey: null }) {
  const { publicEncrypt, constants, createPublicKey, createCipheriv, randomBytes, generateKeyPairSync } = nodeCrypto
  state.pinKey ??= generateKeyPairSync('rsa', { modulusLength: 2048 })
  const enc = (headers, data) => publicEncrypt({ key: createPublicKey({ key: Buffer.from(headers.get('Customer-Public-Rsa-Key'), 'hex'), format: 'der', type: 'spki' }), padding: constants.RSA_PKCS1_PADDING }, data).toString('hex').toUpperCase()
  const bad = (status, code) => ({ status, body: { Errors: { Error: [{ Source: 'MASTERCARD PROCESSING', ReasonCode: code, Description: code, Recoverable: false }] } } })
  const route = (method, path, body, headers, query) => {
    if (method === 'GET' && path.endsWith('/public-keys') && query.get('data_type_to_secure') === 'PIN_BLOCK') return { status: 200, body: { keyIndex: 'A1564386531162', publicRsaKey: state.pinKey.publicKey.export({ format: 'der', type: 'spki' }).toString('hex') } }
    if (!/\/cards\/70001(\/|$)/.test(path)) return sandboxRoutes(method, path, body)
    if (body?.cardExpiryDate && body.cardExpiryDate !== CARD.expiry) return bad(404, 'INVALID_EXPIRY_DATE')
    if (method === 'GET' && path.endsWith('/cards/70001') && headers.get('Customer-Public-Rsa-Key')) return { status: 200, body: { encryptedCardContractNumber: enc(headers, Buffer.from(CARD.pan)), cardExpiryDate: CARD.expiry } }
    if (method === 'POST' && path.endsWith('/card-verification-codes/searches')) return { status: 200, body: { encryptedCardVerificationCode: enc(headers, Buffer.from(CARD.cvc)) } }
    if (method === 'PUT' && path.endsWith('/pin')) {
      if (headers.get('Key-Index') !== 'A1564386531162' || !/^[0-9a-f]+$/.test(body.newPinBlock)) return bad(400, 'REQUEST_VALIDATION')
      state.pinBlocks.push(body.newPinBlock); state.pinSet = true; return { status: 204 }
    }
    if (method === 'POST' && path.endsWith('/pins/searches')) {
      if (!state.pinSet) return bad(400, 'PIN_NOT_FOUND')
      const zpk = randomBytes(16)
      const clear = Buffer.from(`04${CARD.pin}ffffffffff`, 'hex'), panBlock = Buffer.from(`0000${CARD.pan.slice(-13, -1)}`, 'hex')
      const c = createCipheriv('des-ede3-cbc', Buffer.concat([zpk, zpk.subarray(0, 8)]), Buffer.alloc(8)); c.setAutoPadding(false)
      const block = Buffer.concat([c.update(clear.map((b, i) => b ^ panBlock[i])), c.final()])
      return { status: 200, body: { encryptedCardContractNumber: enc(headers, Buffer.from(CARD.pan)), encryptedZpk: enc(headers, Buffer.concat([Buffer.from([0x01, 0x02, 0x00, 0x10]), zpk])), encryptedPinBlock: block.toString('hex') } }
    }
    if (method === 'POST' && path.endsWith('/plastics')) {
      if (body.reissueType !== 'REISSUE') return bad(400, 'REISSUE_TYPE_NOT_SUPPORTED')
      if (!state.pinSet) return bad(400, 'PIN_NOT_FOUND')
      state.plastics++; return { status: 200, body: { newCardExpiryDate: CARD.expiry, plasticId: 1, newSequenceNumber: 2 } }
    }
    return sandboxRoutes(method, path, body)
  }
  return { route, state }
}
