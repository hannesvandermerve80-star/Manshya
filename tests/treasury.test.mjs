import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const t = await import('../src/lib/treasury.ts')
const bal = j => j.lines.reduce((s, l) => s + (l.side === 'debit' ? l.amount : -l.amount), 0)

test('each kind posts one balanced journal on its named accounts', () => {
  for (const [kind, k] of Object.entries(t.TREASURY_KINDS)) {
    if (kind === 'fx-deal') continue
    const [j] = t.treasuryJournals({ kind, currency: 'ZMW', amount: 12_345 })
    assert.equal(bal(j), 0)
    assert.deepEqual(j.lines, [{ code: k.debit, side: 'debit', amount: 12_345 }, { code: k.credit, side: 'credit', amount: 12_345 }])
  }
  assert.ok(!Object.values(t.TREASURY_KINDS).some(k => ['1011', '1020', '2010', '2020', '2030', '4100'].includes(k.debit) || ['1011', '1020', '2010', '2020', '2030', '4100'].includes(k.credit)), 'never drawers, cassettes, customers or income')
})

test('an exchange deal posts two balanced journals against the position, one per currency', () => {
  const deal = { kind: 'fx-deal', sellCurrency: 'ZMW', sellAmount: 1_000_000, sellAccount: '1030', buyCurrency: 'USD', buyAmount: 36_500, buyAccount: '1010' }
  const [a, b] = t.treasuryJournals(deal)
  assert.deepEqual([a.currency, b.currency], ['ZMW', 'USD'])
  assert.equal(bal(a), 0); assert.equal(bal(b), 0)
  assert.deepEqual(a.lines, [{ code: '1970', side: 'debit', amount: 1_000_000 }, { code: '1030', side: 'credit', amount: 1_000_000 }])
  assert.deepEqual(b.lines, [{ code: '1010', side: 'debit', amount: 36_500 }, { code: '1970', side: 'credit', amount: 36_500 }])
  assert.deepEqual(t.drawdowns(deal), [{ code: '1030', currency: 'ZMW', amount: 1_000_000 }])
  assert.equal(t.dealRate(1_000_000, 36_500), '0.0365')
  assert.equal(t.dealRate(100, 300), '3')
})

test('drawdowns: money leaving an asset account, and paying the scheme', () => {
  assert.deepEqual(t.drawdowns({ kind: 'vault-to-bank', currency: 'ZAR', amount: 5 }), [{ code: '1010', currency: 'ZAR', amount: 5 }])
  assert.deepEqual(t.drawdowns({ kind: 'scheme-settlement', currency: 'ZMW', amount: 9 }), [{ code: '2400', currency: 'ZMW', amount: 9 }, { code: '1030', currency: 'ZMW', amount: 9 }])
})

test('liquidity ratio, breach and nothing owed', () => {
  const l = t.liquidity('ZMW', { 1010: 100_000, 1020: 50_000, 1030: 250_000, 2010: 1_500_000, 2020: 500_000, 2400: 0 }, 20)
  assert.deepEqual([l.liquid, l.obligations, l.ratioPct, l.breach], [400_000, 2_000_000, 20, false])
  assert.equal(t.liquidity('ZMW', { 1030: 399_999, 2010: 2_000_000 }, 20).breach, true)
  assert.equal(t.liquidity('ZAR', {}, 20).ratioPct, null)
  assert.equal(t.liquidity('ZAR', {}, 20).breach, false)
})

test('exposure valued in kwacha at the latest approved rate', () => {
  const e = t.exposure({ ZMW: -1_000_000, USD: 36_500, ZAR: 0, EUR: 100 }, { USD: '0.0365' })
  assert.deepEqual(e, [{ currency: 'ZMW', position: -1_000_000, rate: '1', inZmw: -1_000_000 }, { currency: 'USD', position: 36_500, rate: '0.0365', inZmw: 1_000_000 }, { currency: 'EUR', position: 100, rate: null, inZmw: null }])
})

test('cash flow: in and out per day; moves between liquid accounts are neither', () => {
  const f = t.cashFlow([
    { currency: 'ZMW', createdAt: '2026-12-01T10:00:00Z', lines: [{ code: '1030', debit: 10_000 }, { code: '2010', credit: 10_000 }] },
    { currency: 'ZMW', createdAt: '2026-12-01T11:00:00Z', lines: [{ code: '2010', debit: 4_000 }, { code: '1020', credit: 4_000 }] },
    { currency: 'ZMW', createdAt: '2026-12-01T12:00:00Z', lines: [{ code: '1030', debit: 7_000 }, { code: '1010', credit: 7_000 }] },
    { currency: 'ZAR', createdAt: '2026-12-01T22:30:00Z', lines: [{ code: '1030', debit: 500 }, { code: '2010', credit: 500 }] },
  ])
  assert.deepEqual(f, [{ day: '2026-12-01', currency: 'ZMW', inflow: 10_000, outflow: 4_000, net: 6_000 }, { day: '2026-12-02', currency: 'ZAR', inflow: 500, outflow: 0, net: 500 }])
})
