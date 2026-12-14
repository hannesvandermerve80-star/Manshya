import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createPublicKey, createVerify } from 'node:crypto'
import './helpers/ts-resolve.mjs'
import { makeKeys, sandboxEnv, fakeMastercard, sandboxRoutes } from './helpers/mastercard-fake.mjs'

const { oauthEncode, signatureBaseString, authorizationHeader } = await import('../src/lib/mastercard/oauth1.ts')
const jwe = await import('../src/lib/mastercard/jwe.ts')
const { encryptJwe, decryptJwe, publicKeyFingerprint } = jwe
const { sandboxConfig, setMastercardFetch, toApiAmount, sandboxBaseUrl, mastercardRequest } = await import('../src/lib/mastercard/client.ts')
const { updateStipBalance } = await import('../src/lib/mastercard/debit.ts')
const core = await import('../src/lib/mastercard/core.ts')

const keys = makeKeys()
const env = { ...sandboxEnv(keys), NODE_ENV: 'test' }
const parseHeader = h => Object.fromEntries(h.replace(/^OAuth /, '').split(',').map(p => { const [k, v] = p.split('='); return [k, decodeURIComponent(v.slice(1, -1))] }))

test('OAuth 1.0a: RFC 3986 encoding and the signature base string', () => {
  assert.equal(oauthEncode("a b!'()*~"), 'a%20b%21%27%28%29%2A~')
  const base = signatureBaseString('put', 'https://Sandbox.API.mastercard.com/a/b?z=1&a=2 3', { oauth_nonce: 'n', oauth_version: '1.0' })
  assert.equal(base, 'PUT&https%3A%2F%2Fsandbox.api.mastercard.com%2Fa%2Fb&a%3D2%25203%26oauth_nonce%3Dn%26oauth_version%3D1.0%26z%3D1')
})

test('OAuth 1.0a: the header carries a body hash and an RSA-SHA256 signature that verifies', () => {
  const uri = `${sandboxBaseUrl('core')}/cards`, body = '{"encryptedValue":"x"}'
  const h = parseHeader(authorizationHeader({ uri, method: 'POST', body, consumerKey: 'ck!abc', signingKey: keys.signingKey, nonce: 'abc123', timestamp: 1700000000 }))
  assert.equal(h.oauth_signature_method, 'RSA-SHA256'); assert.equal(h.oauth_consumer_key, 'ck!abc')
  assert.equal(h.oauth_body_hash, createHash('sha256').update(body).digest('base64'))
  const { oauth_signature: sig, ...params } = h
  assert.ok(createVerify('RSA-SHA256').update(signatureBaseString('POST', uri, params)).verify(keys.signingPub, sig, 'base64'))
})

test('JWE: RSA-OAEP-256 + A256GCM round trip, kid is the public key fingerprint, tampering and short tags refused', () => {
  const token = encryptJwe('{"balanceAmount":1001.11}', keys.cert)
  assert.deepEqual(JSON.parse(Buffer.from(token.split('.')[0], 'base64url')), { alg: 'RSA-OAEP-256', enc: 'A256GCM', kid: publicKeyFingerprint(keys.cert), cty: 'application/json' })
  assert.equal(publicKeyFingerprint(keys.cert), createHash('sha256').update(createPublicKey(keys.certPem).export({ type: 'spki', format: 'der' })).digest('hex'))
  assert.equal(decryptJwe(token, keys.certKey), '{"balanceAmount":1001.11}')
  const parts = token.split('.'); parts[3] = Buffer.from('tampered').toString('base64url')
  assert.throws(() => decryptJwe(parts.join('.'), keys.certKey))
  const short = token.split('.'); short[4] = Buffer.from(short[4], 'base64url').subarray(0, 4).toString('base64url')
  assert.throws(() => decryptJwe(short.join('.'), keys.certKey), /Invalid JWE/)
})

test('sandbox configuration: sandbox only, refused in production, per-service keys, nothing secret echoed', () => {
  assert.equal(sandboxConfig({ ...env, MASTERCARD_PROCESSING: '' }).ok, false)
  assert.match(sandboxConfig({ ...env, NODE_ENV: 'production' }).reason, /refused in production/)
  assert.match(sandboxConfig({ ...env, MASTERCARD_CONSUMER_KEY: '' }).reason, /CONSUMER_KEY/)
  const bad = sandboxConfig({ ...env, MASTERCARD_SIGNING_KEY: 'not a key' })
  assert.match(bad.reason, /not a valid private key/); assert.ok(!bad.reason.includes('not a key'))
  assert.match(sandboxConfig({ ...env, MASTERCARD_CORE_ENCRYPTION_CERT: 'x' }).reason, /CORE_ENCRYPTION_CERT is not a valid certificate/)
  assert.match(sandboxConfig({ ...env, MASTERCARD_SIGNING_KEY: '', MASTERCARD_SIGNING_KEY_FILE: '/nonexistent/key.pem' }).reason, /cannot be read/)
  assert.match(sandboxConfig({ ...env, MASTERCARD_CORE_ENCRYPTION_CERT: '', MASTERCARD_DEBIT_ENCRYPTION_CERT: '' }).reason, /No Mastercard service/)
  const onlyCore = sandboxConfig({ ...env, MASTERCARD_DEBIT_ENCRYPTION_CERT: '' })
  assert.ok(onlyCore.ok && onlyCore.config.services.core && !onlyCore.config.services.debit)
})

test('requests: encrypted body only, signed, idempotency key sent, encrypted answers and errors read', async () => {
  const cfg = sandboxConfig(env).config
  const fake = fakeMastercard(jwe, keys, sandboxRoutes); setMastercardFetch(fake.fetch)
  try {
    const r = await mastercardRequest(cfg, 'core', { method: 'POST', path: '/clients', body: { clientNumber: 'MNS_1', clientType: 'PR' }, idempotencyKey: core.idempotencyKey('CARD-1', 'client') })
    assert.equal(r.ok, true); assert.equal(r.data.clientId, 40000); assert.equal(r.location, '/clients/40000')
    const c = fake.calls[0]
    assert.equal(c.path, '/global-processing/core/clients'); assert.deepEqual(c.body, { clientNumber: 'MNS_1', clientType: 'PR' })
    assert.match(c.headers['Idempotency-Key'], /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.equal(core.idempotencyKey('CARD-1', 'client'), c.headers['Idempotency-Key'], 'stable for retries'); assert.notEqual(core.idempotencyKey('CARD-1', 'card'), c.headers['Idempotency-Key'])
    const e = await mastercardRequest(cfg, 'core', { method: 'GET', path: '/cards/10001' })
    assert.equal(e.ok, false); assert.equal(e.status, 404); assert.equal(e.reasonCode, 'CARD_CONTRACT_DOES_NOT_EXIST')
    const stip = await updateStipBalance(cfg, { accountContractId: 60001, balanceNgwee: 100_111, referenceDate: new Date('2031-06-25T12:51:31.123Z') })
    assert.equal(stip.ok, true)
    assert.deepEqual(fake.calls.at(-1).body, { balanceAmount: 1001.11, balanceCurrency: 'ZMW', referenceDate: '2031-06-25T12:51:31Z' })
    await assert.rejects(mastercardRequest(cfg, 'core', { method: 'GET', path: '/../x' }), /Invalid path/)
    const noDecrypt = sandboxConfig({ ...env, MASTERCARD_CORE_DECRYPTION_KEY: '' }).config
    assert.equal((await mastercardRequest(noDecrypt, 'core', { method: 'POST', path: '/clients', body: {} })).reasonCode, 'CANNOT_DECRYPT')
    assert.equal(toApiAmount(-250), -2.5); assert.throws(() => toApiAmount(1.5), /whole number/)
  } finally { setMastercardFetch(null) }
})

test('card issuing: client, account contract and card in order, reuse of existing ids, last 4 and expiry, status codes', async () => {
  const cfg = sandboxConfig(env).config, settings = core.issueSettings(env).settings
  const fake = fakeMastercard(jwe, keys, sandboxRoutes); setMastercardFetch(fake.fetch)
  try {
    const card = await core.orderCard(cfg, settings, { cardReference: 'CARD-AB12', customerId: 7, holderName: 'Chipo Mwánza-Banda', accountNumber: '1000000017' })
    assert.deepEqual(card, { clientId: 40000, accountContractId: 60001, cardContractId: 70001, last4: '5330', expiry: '04/30' })
    assert.deepEqual(fake.calls.map(c => `${c.method} ${c.path.replace('/global-processing/core', '')}`), ['POST /clients', 'POST /accounts', 'POST /cards', 'GET /cards/70001'])
    assert.deepEqual(fake.calls[0].body, { clientNumber: 'MNS_7', clientType: 'PR', embossedData: { firstName: 'CHIPO', lastName: 'MWANZA BANDA' } })
    assert.deepEqual(fake.calls[1].body.accountContractData, { accountContractNumber: 'MNS_1000000017', productCode: 'STD-DEBCH-EUR', clientId: 40000, currency: 'ZMW', cbsNumber: '1000000017' })
    assert.deepEqual(fake.calls[2].body, { accountContractId: 60001, clientId: 40000, cardContract: { productCode: 'STD-MCDEBVF-EUR', cbsNumber: 'CARD-AB12', embossedData: { firstName: 'CHIPO', lastName: 'MWANZA BANDA' } } })
    fake.calls.length = 0
    await core.orderCard(cfg, settings, { cardReference: 'CARD-CD34', customerId: 7, holderName: 'Chipo Banda', accountNumber: '1000000017', existingClientId: 40000, existingAccountContractId: 60001 })
    assert.deepEqual(fake.calls.map(c => c.method + ' ' + c.path.split('/').pop()), ['POST cards', 'GET 70001'], 'an existing client and account contract are reused')
    await core.setCardStatus(cfg, 70001, 'blocked', 'test'); assert.deepEqual(fake.calls.at(-1).body, { statusCode: '05', reason: 'test' })
    await core.activateCard(cfg, 70001); assert.deepEqual(fake.calls.at(-1).body, { activated: true })
    await assert.rejects(core.setCardStatus(cfg, 10001, 'lost', 'x'), /CARD_CONTRACT_DOES_NOT_EXIST/)
  } finally { setMastercardFetch(null) }
  assert.deepEqual(['active', 'blocked', 'lost', 'cancelled'].map(s => core.statusCode(s, {})), ['00', '05', '41', '57'])
  assert.equal(core.statusCode('blocked', { MASTERCARD_STATUS_BLOCKED: '59' }), '59'); assert.equal(core.statusCode('blocked', { MASTERCARD_STATUS_BLOCKED: 'bad code!' }), '05')
  assert.deepEqual(core.embossedName('Dr. Bartholomew Alexander Montgomery-Smithson'), { firstName: 'D B A', lastName: 'MONTGOMERY SMITHSON' })
  assert.ok(`${core.embossedName('A Very Long Firstname Montgomeryfitzgeraldson').firstName} x`.length <= 27)
  assert.equal(core.expiryFromYymm('3004'), '04/30'); assert.equal(core.expiryFromYymm('3013'), null); assert.equal(core.last4FromMasked('123456______3456'), '3456')
  assert.equal(core.processorRefFor({ clientId: 1, accountContractId: 2, cardContractId: 3 }, 'CARD-AB12'), 'mpc:1.2.3:CARD-AB12')
  assert.deepEqual(core.parseProcessorRef('mpc:1.2.3:CARD-AB12'), { clientId: 1, accountContractId: 2, cardContractId: 3 }); assert.equal(core.parseProcessorRef('visa:123'), null)
  assert.match(core.issueSettings({}).reason, /PRODUCT_CODE/); assert.match(core.issueSettings({ ...env, MASTERCARD_CLIENT_TYPE: 'X' }).reason, /CLIENT_TYPE/)
})
