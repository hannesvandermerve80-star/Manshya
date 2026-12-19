import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const iso = await import('../src/lib/iso8583.ts')

const auth = (over = {}) => ({ mti: '0100', fields: { 3: '000000', 4: '000000012550', 7: '1219090000', 11: '000123', 18: '5411', 22: '071', 32: '123456', 37: 'RRN000000001', 41: 'POS00001', 43: 'Shoprite Manda Hill      Lusaka       ZM', 48: iso.writeTlv({ TK: 'tok_abc123456' }), 49: '967', ...over } })

test('encode and decode round trip, with fixed padding and variable lengths', () => {
  const raw = iso.encodeIso(auth())
  assert.equal(raw.slice(0, 4), '0100')
  assert.equal(raw.length, 4 + 16 + 6 + 12 + 10 + 6 + 4 + 3 + (2 + 6) + 12 + 8 + 40 + (3 + 18) + 3)
  const back = iso.decodeIso(raw)
  assert.equal(back.mti, '0100')
  assert.equal(back.fields[4], '000000012550')
  assert.equal(back.fields[32], '123456')
  assert.equal(back.fields[43], 'Shoprite Manda Hill      Lusaka       ZM')
  assert.deepEqual(iso.readTlv(back.fields[48]), { TK: 'tok_abc123456' })
})

test('bitmap: primary only below 65, secondary bitmap for field 70 and 90', () => {
  assert.equal(iso.encodeIso({ mti: '0800', fields: { 11: '1' } }).slice(4, 20), '0020000000000000')
  const echo = iso.encodeIso({ mti: '0800', fields: { 7: '1219090000', 11: '000001', 70: '301' } })
  assert.equal(echo.slice(4, 36), '8220000000000000' + '0400000000000000')
  assert.deepEqual(iso.decodeIso(echo).fields, { 7: '1219090000', 11: '000001', 70: '301' })
})

test('card data fields are refused before anything else', () => {
  // Hand-built: bitmap with field 2 (card number) set.
  const raw = '0100' + '4000000000000000' + '164111111111111111'
  assert.throws(() => iso.decodeIso(raw), /Card data fields are not accepted \(2\)/)
  const pin = '0100' + '0000000000001000' + '1234567890ABCDEF'
  assert.throws(() => iso.decodeIso(pin), /\(52\)/)
  assert.throws(() => iso.encodeIso({ mti: '0100', fields: { 2: '4111111111111111' } }), /not supported/)
})

test('malformed messages are refused', () => {
  const good = iso.encodeIso(auth())
  assert.throws(() => iso.decodeIso(good + 'X'), /after the last field/)
  assert.throws(() => iso.decodeIso(good.slice(0, -2)), /cut short/)
  assert.throws(() => iso.decodeIso('01G0'), /MTI/)
  assert.throws(() => iso.decodeIso('0100ZZZZ000000000000'), /bitmap/)
  assert.throws(() => iso.decodeIso(good.replace('000000012550', '0000000125A0')), /invalid characters/)
  assert.throws(() => iso.decodeIso('0100' + '0000000000000001' + 'x'), /not supported/, 'field 64 (MAC) is not implemented')
  assert.throws(() => iso.decodeIso('0'.repeat(5000)), /too long/)
  assert.throws(() => iso.decodeIso('0100\u00e9'), /ASCII/)
  assert.throws(() => iso.encodeIso({ mti: '0100', fields: { 4: '1'.repeat(13) } }), /longer/)
  assert.throws(() => iso.readTlv('TK005ab'), /TLV/)
})

test('authorisation maps to the normalised operation: token, amount, currency, merchant, channel', () => {
  const op = iso.toOperation(iso.decodeIso(iso.encodeIso(auth())))
  assert.deepEqual(op, { operation: 'authorize', data: { networkReference: '123456:RRN000000001', cardToken: 'tok_abc123456', amount: 12_550, currency: 'ZMW', merchant: { name: 'Shoprite Manda Hill', category: '5411', country: 'ZM' }, channel: 'contactless' } })
  assert.equal(iso.toOperation(auth({ 3: '010000', 22: '051' })).data.channel, 'atm')
  assert.equal(iso.toOperation(auth({ 22: '812' })).data.channel, 'online')
  assert.equal(iso.toOperation(auth({ 22: '051' })).data.channel, 'pos')
  assert.throws(() => iso.toOperation(auth({ 48: iso.writeTlv({ XX: '1' }) })), /token/)
  assert.throws(() => iso.toOperation(auth({ 49: '999' })), /currency/)
  assert.throws(() => iso.toOperation(auth({ 4: '000000000000' })), /positive/)
  assert.throws(() => iso.toOperation(auth({ 3: '310000' })), /purchase/)
  const { 37: _drop, ...noRrn } = auth().fields
  assert.throws(() => iso.toOperation({ mti: '0100', fields: noRrn }), /Field 37/)
})

test('completion, reversal, refund and echo', () => {
  const base = { 3: '000000', 11: '000124', 32: '123456', 37: 'RRN000000001' }
  assert.deepEqual(iso.toOperation({ mti: '0220', fields: { ...base, 4: '000000010000' } }), { operation: 'capture', data: { networkReference: '123456:RRN000000001', amount: 10_000 } })
  assert.deepEqual(iso.toOperation({ mti: '0400', fields: base }), { operation: 'reverse', data: { networkReference: '123456:RRN000000001' } })
  assert.deepEqual(iso.toOperation({ mti: '0420', fields: base }).operation, 'reverse')
  assert.deepEqual(iso.toOperation({ mti: '0200', fields: { ...base, 3: '200000', 37: 'RRN000000002', 4: '000000002500', 48: iso.writeTlv({ OR: 'RRN000000001' }) } }),
    { operation: 'refund', data: { networkReference: '123456:RRN000000002', originalReference: '123456:RRN000000001', amount: 2_500 } })
  assert.throws(() => iso.toOperation({ mti: '0200', fields: { ...base, 3: '200000', 4: '000000002500' } }), /original/)
  assert.deepEqual(iso.toOperation({ mti: '0800', fields: { 11: '1', 70: '301' } }), { operation: 'echo' })
  assert.throws(() => iso.toOperation({ mti: '0800', fields: { 11: '1', 70: '001' } }), /echo/)
  assert.throws(() => iso.toOperation({ mti: '0300', fields: base }), /not supported/)
})

test('responses: MTI + 10, identifying fields echoed, response and approval codes', () => {
  const req = iso.decodeIso(iso.encodeIso(auth()))
  const ok = iso.buildResponse(req, 'approved', 'CARD-AUTH-9F3A21')
  assert.equal(ok.mti, '0110')
  assert.deepEqual([ok.fields[39], ok.fields[38], ok.fields[11], ok.fields[37], ok.fields[4]], ['00', '9F3A21', '000123', 'RRN000000001', '000000012550'])
  assert.equal(ok.fields[48], undefined, 'the token is not echoed')
  assert.equal(iso.buildResponse(req, 'insufficient_funds').fields[39], '51')
  assert.equal(iso.buildResponse(req, 'insufficient_funds').fields[38], undefined)
  assert.equal(iso.buildResponse(req, 'daily_limit').fields[39], '61')
  assert.equal(iso.buildResponse(req, 'something_new').fields[39], '05')
  assert.equal(iso.responseMti('0420'), '0430'); assert.equal(iso.responseMti('0800'), '0810'); assert.equal(iso.responseMti('0220'), '0230')
  assert.doesNotThrow(() => iso.decodeIso(iso.encodeIso(ok)))
})
