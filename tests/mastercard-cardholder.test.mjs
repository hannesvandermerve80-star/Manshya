import { test } from 'node:test'
import assert from 'node:assert/strict'
import { constants, createCipheriv, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes, createPublicKey } from 'node:crypto'
import './helpers/ts-resolve.mjs'
import { makeKeys, sandboxEnv, fakeMastercard, cardholderRoutes, CARD } from './helpers/mastercard-fake.mjs'

const c = await import('../src/lib/card-crypto.ts')
const secure = await import('../src/lib/card-secure.ts')
const jwe = await import('../src/lib/mastercard/jwe.ts')
const { sandboxConfig, setMastercardFetch } = await import('../src/lib/mastercard/client.ts')
const core = await import('../src/lib/mastercard/core.ts')
const { stipBalance, stipTargets } = await import('../src/lib/stip-sync.ts')

const keys = makeKeys()
const config = sandboxConfig({ ...sandboxEnv(keys), NODE_ENV: 'test' }).config

test('device crypto: TDES-CBC (K1K2K1, zero IV) and RSA PKCS #1 v1.5 match OpenSSL', async () => {
  const key = randomBytes(16), clear = randomBytes(16)
  const e = createCipheriv('des-ede3-cbc', Buffer.concat([key, key.subarray(0, 8)]), Buffer.alloc(8)); e.setAutoPadding(false)
  assert.deepEqual(Buffer.from(c.tdesCbcDecrypt(new Uint8Array(key), new Uint8Array(Buffer.concat([e.update(clear), e.final()])))), clear)
  assert.throws(() => c.tdesCbcDecrypt(new Uint8Array(8), new Uint8Array(8)), /Unusable key/)
  const dk = await c.deviceKey()
  assert.match(dk.publicKeyHex, /^30820122300D06092A864886F70D0101010500[0-9A-F]+$/)
  const pub = createPublicKey({ key: Buffer.from(dk.publicKeyHex, 'hex'), format: 'der', type: 'spki' })
  assert.deepEqual(Buffer.from(dk.decrypt(publicEncrypt({ key: pub, padding: constants.RSA_PKCS1_PADDING }, Buffer.from('hello')).toString('hex'))).toString(), 'hello')
  assert.throws(() => dk.decrypt('00'.repeat(256)), /Could not decrypt/)
  const mp = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const out = await c.encryptNewPin('4205', mp.publicKey.export({ format: 'der', type: 'spki' }).toString('hex'))
  assert.equal(out, out.toLowerCase()); assert.equal(out.length, 512)
  const block = privateDecrypt({ key: mp.privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(out, 'hex')).toString('hex')
  assert.match(block, /^144205[0-9a-f]{10}$/)
  assert.throws(() => c.iso1PinBlock('12a4'), /4 to 12 digits/)
})

test('device crypto: Mastercard Processing formats (PAN text, ZPK key block, ISO 9564 format 0)', () => {
  assert.equal(c.panFrom(new Uint8Array(Buffer.from('5290848056552490'))), '5290848056552490')
  assert.equal(c.cvcFrom(new Uint8Array(Buffer.from('347'))), '347')
  assert.throws(() => c.panFrom(new Uint8Array(Buffer.from('abc'))), /card number/)
  const zpk = randomBytes(16)
  assert.deepEqual(Buffer.from(c.zpkFrom(new Uint8Array(Buffer.concat([Buffer.from([1, 2, 0, 16]), zpk])))), zpk)
  assert.throws(() => c.zpkFrom(new Uint8Array([1, 2, 0, 9, 1, 2])), /Unusable key/)
  const pan = '5290848056552490', panBlock = Buffer.from(`0000${pan.slice(-13, -1)}`, 'hex')
  const clear = Buffer.from('044205ffffffffff', 'hex').map((b, i) => b ^ panBlock[i])
  assert.equal(c.pinFromIso0(new Uint8Array(clear), pan), '4205')
  assert.throws(() => c.pinFromIso0(new Uint8Array(clear), '5290848056559990'), /Could not read the PIN/)
})

test('cardholder checks: device key, PIN block, card states, processor errors never echoed', () => {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const hex = publicKey.export({ format: 'der', type: 'spki' }).toString('hex')
  assert.equal(secure.deviceKeyHex(hex), hex.toUpperCase())
  assert.equal(secure.deviceKeyHex(generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'der', type: 'spki' }).toString('hex')), null)
  assert.equal(secure.deviceKeyHex(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'der', type: 'spki' }).toString('hex').padEnd(600, '0')), null)
  assert.equal(secure.deviceKeyHex('zz'), null)
  assert.deepEqual(secure.encryptedPinInput({ keyIndex: 'A1564386531162', pinBlock: 'ab'.repeat(256) }), { keyIndex: 'A1564386531162', newPinBlock: 'ab'.repeat(256) })
  assert.equal(secure.encryptedPinInput({ keyIndex: 'A1', pinBlock: '1234' }), null)
  assert.equal(secure.encryptedPinInput({ keyIndex: '../x', pinBlock: 'ab'.repeat(256) }), null)
  const card = { status: 'active', processorRef: 'mpc:40000.60001.70001:CARD-1', expiry: '04/30' }
  assert.equal(secure.cardSecureProblem('details', card), null)
  assert.equal(secure.cardSecureProblem('details', { ...card, status: 'blocked' })?.status, 409)
  assert.equal(secure.cardSecureProblem('pin-set', { ...card, status: 'issued' }), null)
  assert.equal(secure.cardSecureProblem('physical', { ...card, physicalOrderedAt: '2026-12-14' })?.error, 'Your physical card is already ordered.')
  assert.equal(secure.cardSecureProblem('details', { ...card, processorRef: null })?.status, 409)
  assert.equal(secure.cardSecureError('physical', 'PIN_NOT_FOUND').error, 'Set your card PIN first.')
  assert.equal(secure.cardSecureError('details', 'SOMETHING <script>').status, 502)
  assert.equal(core.yymmFromExpiry('04/30'), '3004'); assert.equal(core.yymmFromExpiry('13/30'), null)
})

test('cardholder services end to end against the sandbox: details, set PIN, show PIN, physical card', async () => {
  const { route, state } = cardholderRoutes()
  const fake = fakeMastercard(jwe, keys, route)
  setMastercardFetch(fake.fetch)
  try {
    const dk = await c.deviceKey()
    const details = await core.getEncryptedCardDetails(config, 70001, dk.publicKeyHex, CARD.expiry)
    // The server only ever holds ciphertext; the device reads it.
    assert.ok(!JSON.stringify(details).includes(CARD.pan))
    assert.deepEqual(c.readCardDetails(dk, details), { pan: CARD.pan, cvc: CARD.cvc })
    const get = fake.calls.find(x => x.method === 'GET')
    assert.equal(new Headers(get.headers).get('Customer-Public-Rsa-Key'), dk.publicKeyHex)

    await assert.rejects(core.getEncryptedPin(config, 70001, dk.publicKeyHex, CARD.expiry), e => e.reasonCode === 'PIN_NOT_FOUND')
    await assert.rejects(core.orderPhysicalCard(config, 70001, 'CARD-1'), e => e.reasonCode === 'PIN_NOT_FOUND')

    const k = await core.getPinPublicKey(config)
    assert.equal(k.keyIndex, 'A1564386531162')
    await core.setPin(config, 70001, { keyIndex: k.keyIndex, newPinBlock: await c.encryptNewPin('4205', k.publicRsaKey), cardExpiryDate: CARD.expiry })
    const sent = privateDecrypt({ key: state.pinKey.privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(state.pinBlocks[0], 'hex')).toString('hex')
    assert.match(sent, /^144205/)
    await assert.rejects(core.setPin(config, 70001, { keyIndex: 'x/../y', newPinBlock: 'ab', cardExpiryDate: CARD.expiry }), e => e.reasonCode === 'REQUEST_VALIDATION')

    const pin = await core.getEncryptedPin(config, 70001, dk.publicKeyHex, CARD.expiry)
    assert.equal(c.readPin(dk, pin), CARD.pin)
    await assert.rejects(core.getEncryptedPin(config, 70001, dk.publicKeyHex, '2101'), e => e.reasonCode === 'INVALID_EXPIRY_DATE')

    const plastic = await core.orderPhysicalCard(config, 70001, 'CARD-1')
    assert.deepEqual(plastic, { newCardExpiryDate: '3004', newSequenceNumber: '2' })
    const order = fake.calls.findLast(x => x.path.endsWith('/plastics'))
    assert.equal(order.body.reissueType, 'REISSUE')
    assert.ok(new Headers(order.headers).get('Idempotency-Key'))
  } finally { setMastercardFetch(null) }
})

test('card details are refused when the processor answers in clear', async () => {
  const fake = fakeMastercard(jwe, keys, (m, p) => p.endsWith('/searches') ? { status: 200, body: { cardVerificationCode: '347' } } : { status: 200, body: { cardContractNumber: CARD.pan } })
  setMastercardFetch(fake.fetch)
  try { await assert.rejects(core.getEncryptedCardDetails(config, 70001, 'AB', '3004'), e => e.reasonCode === 'NOT_ENCRYPTED') } finally { setMastercardFetch(null) }
})

test('STIP balance: spendable now, never negative, zero for an account that is not active; one contract per account', () => {
  assert.equal(stipBalance('active', 12345), 12345)
  assert.equal(stipBalance('active', -5), 0)
  assert.equal(stipBalance('frozen', 500), 0)
  assert.equal(stipBalance('active', 1.5), 0)
  const t = stipTargets([{ account: 7, processorRef: 'mpc:1.60001.70001:CARD-A' }, { account: 7, processorRef: 'mpc:1.60009.70009' }, { account: { id: 8 }, processorRef: 'mpc:2.60002.70002' }, { account: 9, processorRef: 'manual-123' }])
  assert.deepEqual([...t], [[7, 60001], [8, 60002]])
})
