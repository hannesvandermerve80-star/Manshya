import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const f = await import('../src/lib/fraud.ts')
const t = f.fraudThresholds('ZMW', {})
const calm = { amount: 50_000, recentOut10m: 0, recentOutHour: 0, typicalAmount: 40_000, newRecipient: false, deviceAgeHours: null, contactChangedHours: null, dormantDays: 3, balanceShare: 0.1, hourLusaka: 14, accountAgeDays: 400 }

test('fraud: thresholds and defaults', () => {
  assert.deepEqual([t.review, t.block, t.max10m, t.maxHour, t.floor, t.large], [40, 70, 6, 15, 100_000, 1_000_000])
  assert.equal(f.fraudThresholds('ZMW', { FRAUD_REVIEW_SCORE: '80', FRAUD_BLOCK_SCORE: '50' }).block, 81, 'block stays above review')
  assert.equal(f.fraudThresholds('ZAR', {}).floor, 75_000)
  assert.equal(f.releaseHours({}), 24); assert.equal(f.releaseHours({ FRAUD_RELEASE_HOURS: '500' }), 24)
  assert.equal(f.lusakaHour(Date.parse('2026-12-18T23:30:00Z')), 1)
})

test('fraud: an ordinary payment is allowed', () => {
  const v = f.scoreOutflow(calm, t)
  assert.equal(v.decision, 'allow'); assert.equal(v.score, 0)
})

test('fraud: account takeover pattern is blocked', () => {
  const v = f.scoreOutflow({ ...calm, amount: 900_000, typicalAmount: 40_000, newRecipient: true, deviceAgeHours: 2, contactChangedHours: 5, balanceShare: 0.97 }, t)
  assert.equal(v.decision, 'block'); assert.ok(v.score >= 70)
  assert.ok(v.reasons.some(r => r.includes('email or phone changed')))
})

test('fraud: a new recipient from a new device is reviewed, not blocked', () => {
  const v = f.scoreOutflow({ ...calm, newRecipient: true, deviceAgeHours: 10, hourLusaka: 2 }, t)
  assert.equal(v.score, 45); assert.equal(v.decision, 'review')
})

test('fraud: velocity limits block on their own', () => {
  assert.equal(f.scoreOutflow({ ...calm, recentOut10m: 6 }, t).velocity, true)
  assert.equal(f.scoreOutflow({ ...calm, recentOut10m: 6 }, t).decision, 'block')
  assert.equal(f.scoreOutflow({ ...calm, recentOutHour: 15 }, t).decision, 'block')
  const burst = f.scoreOutflow({ ...calm, recentOut10m: 2 }, t)
  assert.equal(burst.velocity, false); assert.equal(burst.score, 20)
})

test('fraud: small amounts do not trip amount-based signals', () => {
  const v = f.scoreOutflow({ ...calm, amount: 5_000, typicalAmount: 100, balanceShare: 1, dormantDays: 400, accountAgeDays: 2 }, t)
  assert.equal(v.score, 0)
  assert.equal(f.scoreOutflow({ ...calm, amount: 500_000, typicalAmount: null }, t).score, 15)
})

test('fraud: fingerprints identify one payment', () => {
  const a = f.fingerprintOf({ channel: 'transfer', accountId: 4, counterparty: '1234567890', amount: 100 })
  assert.equal(a, 'transfer|4|1234567890|100')
  assert.notEqual(a, f.fingerprintOf({ channel: 'transfer', accountId: 4, counterparty: '1234567890', amount: 101 }))
})
