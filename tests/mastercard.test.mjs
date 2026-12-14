import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, createVerify, generateKeyPairSync, X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import './helpers/ts-resolve.mjs'

const { oauthEncode, signatureBaseString, authorizationHeader } = await import('../src/lib/mastercard/oauth1.ts')
const { encryptJwe, decryptJwe, publicKeyFingerprint } = await import('../src/lib/mastercard/jwe.ts')
const { sandboxConfig, updateStipBalance, toApiAmount, SANDBOX_BASE_URL } = await import('../src/lib/mastercard/processing.ts')

// A throwaway key pair and self-signed certificate, made for this test run only.
const dir = mkdtempSync(join(tmpdir(), 'mc-test-'))
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '2', '-subj', '/CN=manshya-test'], { stdio: 'ignore' })
const certPem = readFileSync(join(dir, 'c.pem'), 'utf8'), certKeyPem = readFileSync(join(dir, 'k.pem'), 'utf8')
rmSync(dir, { recursive: true, force: true })
const cert = new X509Certificate(certPem)
const { privateKey: signingKey, publicKey: signingPub } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const { createPrivateKey } = await import('node:crypto')
const certKey = createPrivateKey(certKeyPem)

const parseHeader = h => Object.fromEntries(h.replace(/^OAuth /, '').split(',').map(p => { const [k, v] = p.split('='); return [k, decodeURIComponent(v.slice(1, -1))] }))

test('OAuth 1.0a: RFC 3986 encoding and the signature base string', () => {
  assert.equal(oauthEncode("a b!'()*~"), 'a%20b%21%27%28%29%2A~')
  const base = signatureBaseString('put', 'https://Sandbox.API.mastercard.com/a/b?z=1&a=2 3', { oauth_nonce: 'n', oauth_version: '1.0' })
  assert.equal(base, 'PUT&https%3A%2F%2Fsandbox.api.mastercard.com%2Fa%2Fb&a%3D2%25203%26oauth_nonce%3Dn%26oauth_version%3D1.0%26z%3D1')
})

test('OAuth 1.0a: the header carries a body hash and an RSA-SHA256 signature that verifies', () => {
  const uri = `${SANDBOX_BASE_URL}/accounts/60001/stip-balance`, body = '{"encryptedValue":"x"}'
  const h = parseHeader(authorizationHeader({ uri, method: 'PUT', body, consumerKey: 'ck!abc', signingKey, nonce: 'abc123', timestamp: 1700000000 }))
  assert.equal(h.oauth_signature_method, 'RSA-SHA256'); assert.equal(h.oauth_consumer_key, 'ck!abc'); assert.equal(h.oauth_version, '1.0')
  assert.equal(h.oauth_body_hash, createHash('sha256').update(body).digest('base64'))
  const { oauth_signature: sig, ...params } = h
  const ok = createVerify('RSA-SHA256').update(signatureBaseString('PUT', uri, params)).verify(signingPub, sig, 'base64')
  assert.ok(ok, 'the signature verifies with the public key')
  const other = parseHeader(authorizationHeader({ uri, method: 'PUT', body: body + ' ', consumerKey: 'ck!abc', signingKey, nonce: 'abc123', timestamp: 1700000000 }))
  assert.notEqual(other.oauth_body_hash, h.oauth_body_hash, 'any change to the body changes the hash')
})

test('JWE: RSA-OAEP-256 + A256GCM round trip, kid is the public key fingerprint, tampering is detected', () => {
  const jwe = encryptJwe('{"balanceAmount":1001.11}', cert)
  const header = JSON.parse(Buffer.from(jwe.split('.')[0], 'base64url'))
  assert.deepEqual(header, { alg: 'RSA-OAEP-256', enc: 'A256GCM', kid: publicKeyFingerprint(cert), cty: 'application/json' })
  assert.equal(publicKeyFingerprint(cert), createHash('sha256').update(createPublicKey(certPem).export({ type: 'spki', format: 'der' })).digest('hex'))
  assert.equal(decryptJwe(jwe, certKey), '{"balanceAmount":1001.11}')
  const parts = jwe.split('.'); parts[3] = Buffer.from('tampered').toString('base64url')
  assert.throws(() => decryptJwe(parts.join('.'), certKey))
  const short = jwe.split('.'); short[4] = Buffer.from(short[4], 'base64url').subarray(0, 4).toString('base64url')
  assert.throws(() => decryptJwe(short.join('.'), certKey), /Invalid JWE/, 'a truncated authentication tag is refused')
})

const env = { MASTERCARD_PROCESSING: 'sandbox', MASTERCARD_CONSUMER_KEY: 'ck', MASTERCARD_SIGNING_KEY: signingKey.export({ type: 'pkcs8', format: 'pem' }), MASTERCARD_ENCRYPTION_CERT: certPem, MASTERCARD_DECRYPTION_KEY: certKeyPem, NODE_ENV: 'test' }

test('sandbox configuration: sandbox only, refused in production, keys checked, nothing secret in reasons', () => {
  assert.equal(sandboxConfig({ ...env, MASTERCARD_PROCESSING: '' }).ok, false)
  assert.match(sandboxConfig({ ...env, NODE_ENV: 'production' }).reason, /refused in production/)
  assert.match(sandboxConfig({ ...env, MASTERCARD_CONSUMER_KEY: '' }).reason, /CONSUMER_KEY/)
  const bad = sandboxConfig({ ...env, MASTERCARD_SIGNING_KEY: 'not a key' })
  assert.match(bad.reason, /not a valid private key/); assert.ok(!bad.reason.includes('not a key'), 'the value is never echoed')
  assert.match(sandboxConfig({ ...env, MASTERCARD_ENCRYPTION_CERT: 'x' }).reason, /not a valid certificate/)
  assert.match(sandboxConfig({ ...env, MASTERCARD_SIGNING_KEY: '', MASTERCARD_SIGNING_KEY_FILE: '/nonexistent/key.pem' }).reason, /cannot be read/)
  assert.equal(sandboxConfig(env).ok, true)
})

test('STIP balance update: encrypted, signed PUT to the sandbox; 204 succeeds; errors keep only the reason', async () => {
  const cfg = sandboxConfig(env).config
  let seen
  const fake = async (url, init) => { seen = { url, init }; return new Response(null, { status: 204, headers: { 'X-MC-Correlation-ID': 'corr-1' } }) }
  const r = await updateStipBalance(cfg, { accountContractId: 60001, balanceNgwee: 100_111, referenceDate: new Date('2031-06-25T12:51:31.123Z') }, fake)
  assert.deepEqual(r, { ok: true, status: 204, correlationId: 'corr-1' })
  assert.equal(seen.url, 'https://sandbox.api.mastercard.com/global-processing/debit/accounts/60001/stip-balance')
  assert.equal(seen.init.method, 'PUT')
  const sent = JSON.parse(seen.init.body)
  assert.deepEqual(Object.keys(sent), ['encryptedValue'], 'only the encrypted value is sent')
  assert.deepEqual(JSON.parse(decryptJwe(sent.encryptedValue, certKey)), { balanceAmount: 1001.11, balanceCurrency: 'ZMW', referenceDate: '2031-06-25T12:51:31Z' })
  assert.equal(parseHeader(seen.init.headers.Authorization).oauth_body_hash, createHash('sha256').update(seen.init.body).digest('base64'))
  const notFound = async () => new Response(JSON.stringify({ Errors: { Error: [{ Source: 'CMS', ReasonCode: 'ACCOUNT_CONTRACT_DOES_NOT_EXIST', Description: 'Account contract with id 10001 not found.', Recoverable: false }] } }), { status: 404 })
  const e = await updateStipBalance(cfg, { accountContractId: 10001, balanceNgwee: 100 }, notFound)
  assert.equal(e.ok, false); assert.equal(e.status, 404); assert.equal(e.reasonCode, 'ACCOUNT_CONTRACT_DOES_NOT_EXIST')
  const encErr = async () => new Response(JSON.stringify({ encryptedValue: encryptJwe(JSON.stringify({ Errors: { Error: [{ ReasonCode: 'OPERATION_DENIED', Description: 'Denied.' }] } }), cert) }), { status: 403 })
  assert.equal((await updateStipBalance(cfg, { accountContractId: 5, balanceNgwee: 100 }, encErr)).reasonCode, 'OPERATION_DENIED', 'encrypted errors are read')
  await assert.rejects(updateStipBalance(cfg, { accountContractId: 0, balanceNgwee: 100 }, fake), /account contract/)
  await assert.rejects(updateStipBalance(cfg, { accountContractId: 1, balanceNgwee: 1.5 }, fake), /whole number/)
  assert.equal(toApiAmount(-250), -2.5)
})
