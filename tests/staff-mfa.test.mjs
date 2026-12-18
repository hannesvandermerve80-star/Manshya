import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const t = await import('../src/lib/totp.ts')
const m = await import('../src/lib/staff-mfa.ts')
const RFC = t.base32Encode(Buffer.from('12345678901234567890'))

test('totp: RFC 6238 SHA-1 test vectors', () => {
  assert.equal(RFC, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  for (const [time, code] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']]) {
    assert.equal(t.totpAt(RFC, Math.floor(time / 30), 8), code, `t=${time}`)
  }
  assert.equal(t.totpAt(RFC, 1), '287082')
  assert.deepEqual(t.base32Decode(t.base32Encode(Buffer.from('hello world!'))), Buffer.from('hello world!'))
  assert.equal(t.newTotpSecret().length, 32)
})

test('totp: one step of drift either way, no reuse, no guessing formats', () => {
  const now = 1_700_000_000_000, step = t.stepOf(now)
  assert.equal(t.matchTotp(RFC, t.totpAt(RFC, step), now), step)
  assert.equal(t.matchTotp(RFC, t.totpAt(RFC, step - 1), now), step - 1)
  assert.equal(t.matchTotp(RFC, t.totpAt(RFC, step + 1), now), step + 1)
  assert.equal(t.matchTotp(RFC, t.totpAt(RFC, step - 2), now), null)
  assert.equal(t.matchTotp(RFC, t.totpAt(RFC, step), now, step), null, 'a code already used is refused')
  assert.equal(t.matchTotp(RFC, t.totpAt(RFC, step - 1), now, step - 1 + 0), null)
  assert.equal(t.matchTotp(RFC, '12345', now), null); assert.equal(t.matchTotp(RFC, 'abcdef', now), null)
  assert.match(t.otpauthUri(RFC, 'a@b.c'), /^otpauth:\/\/totp\/Manshya%20back%20office%3Aa%40b\.c\?secret=GEZ.*&digits=6&period=30$/)
})

test('totp: sealed secrets and recovery codes', () => {
  const key = 'x'.repeat(48)
  const sealed = t.sealSecret(RFC, key)
  assert.ok(!sealed.includes(RFC)); assert.equal(t.openSecret(sealed, key), RFC)
  assert.throws(() => t.openSecret(sealed, 'y'.repeat(48)))
  assert.notEqual(t.sealSecret(RFC, key), sealed, 'a fresh IV every time')
  const codes = t.newRecoveryCodes()
  assert.equal(codes.length, 10); assert.equal(new Set(codes).size, 10)
  for (const c of codes) assert.match(c, /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/)
  assert.equal(t.recoveryHash(codes[0].toLowerCase().replace(/-/g, ' '), key), t.recoveryHash(codes[0], key))
  assert.notEqual(t.recoveryHash(codes[0], key), t.recoveryHash(codes[0], 'z'.repeat(48)))
})

test('staff-mfa: staff rights only after this session is confirmed, and not for long', () => {
  const now = Date.parse('2026-12-18T10:00:00Z')
  const admin = { collection: 'admins', _sid: 's1', mfaEnabledAt: '2026-12-01T00:00:00Z', mfaSessions: [{ sid: 's1', at: '2026-12-18T09:00:00Z' }] }
  assert.equal(m.isStaffUser(admin, now, {}), true)
  assert.equal(m.isStaffUser({ ...admin, _sid: 's2' }, now, {}), false, 'another session is not confirmed')
  assert.equal(m.isStaffUser({ ...admin, _sid: undefined }, now, {}), false)
  assert.equal(m.isStaffUser({ ...admin, mfaEnabledAt: null }, now, {}), false)
  assert.equal(m.isStaffUser(admin, Date.parse('2026-12-18T21:01:00Z'), {}), false, 'expires after 12 hours')
  assert.equal(m.isStaffUser(admin, Date.parse('2026-12-18T21:01:00Z'), { STAFF_MFA_SESSION_HOURS: '24' }), true)
  assert.equal(m.isStaffUser({ ...admin, mfaSessions: [{ sid: 's1', at: '2027-01-01T00:00:00Z' }] }, now, {}), false, 'a future time is not trusted')
  assert.equal(m.isStaffUser({ ...admin, collection: 'users' }, now, {}), false)
  assert.equal(m.isStaffUser({ collection: 'admins' }, now, { STAFF_MFA_REQUIRED: 'false' }), true, 'break-glass setting')
  assert.equal(m.staffPendingMfa({ collection: 'admins', _sid: 's1' }, now, {}), true)
  assert.equal(m.staffPendingMfa(admin, now, {}), false)
  assert.equal(m.mfaSessionHours({ STAFF_MFA_SESSION_HOURS: '99' }), 12)
  const next = m.withConfirmedSession(admin, 's3', now, {})
  assert.deepEqual(next.map(s => s.sid), ['s1', 's3'])
})
