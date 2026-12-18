import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const fx = await import('../src/lib/fx-rates.ts')
const cur = await import('../src/lib/currency.ts')

test('cash currencies: ledger list, banknotes, formatting', () => {
  assert.deepEqual([...cur.ledgerCurrencies], ['ZMW', 'ZAR', 'USD', 'EUR', 'GBP', 'CHF'])
  assert.equal(cur.isCashOnly('USD'), true); assert.equal(cur.isCashOnly('ZAR'), false); assert.equal(cur.isLedgerCurrency('BWP'), false)
  assert.deepEqual(cur.LEDGER_CURRENCY_INFO.GBP.notes, [50, 20, 10, 5])
  for (const c of cur.ledgerCurrencies) assert.deepEqual([...cur.LEDGER_CURRENCY_INFO[c].notes], [...cur.LEDGER_CURRENCY_INFO[c].notes].sort((a, b) => b - a), `${c} notes largest first`)
  assert.equal(cur.formatLedgerAmount(10_050, 'USD'), 'US$ 100.50'); assert.equal(cur.formatLedgerAmount(500, 'EUR'), '€ 5.00')
})

test('cash quote: worked example, kwacha account buying US dollar notes', () => {
  // Treasury rate: 1 ZMW = 0.0365 USD (about 27.40 ZMW per USD), FX fee 1.5% (150 bps), minimum K10.00.
  // US$100.00 = 10 000 cents. Cost = ceil(10 000 / 0.0365) = ceil(273 972.60…) = 273 973 ngwee (K2 739.73).
  // FX fee = max(1 000, ceil(273 973 × 150 / 10 000) = ceil(4 109.595) = 4 110) = 4 110 ngwee. ATM fee K15.00 = 1 500.
  // Debit = 273 973 + 4 110 + 1 500 = 279 583 ngwee (K2 795.83).
  const q = fx.cashQuote({ from: 'ZMW', to: 'USD', rate: '0.0365', feeBps: 150, feeMinimum: 1000 }, 10_000, 1500)
  assert.deepEqual({ cost: q.cost, fxFee: q.fxFee, atmFee: q.atmFee, debit: q.debitAmount, cash: q.cashAmount }, { cost: 273_973, fxFee: 4_110, atmFee: 1_500, debit: 279_583, cash: 10_000 })
  assert.equal(q.inverseRate, '27.39726027')
  assert.equal(q.rate, '0.0365')
})

test('cash quote: minimum fee, exact division, rounding never in the customer\'s favour beyond a minor unit', () => {
  // 1 ZAR = 0.05 EUR (20 ZAR per EUR); €50.00 = 5 000 cents costs exactly 100 000 ZAR cents; fee 0 bps, min R5.00.
  const q = fx.cashQuote({ from: 'ZAR', to: 'EUR', rate: '0.05', feeBps: 0, feeMinimum: 500 }, 5_000)
  assert.deepEqual([q.cost, q.fxFee, q.debitAmount], [100_000, 500, 100_500])
  // The cost always buys at least the notes: cost × rate ≥ cash, and (cost − 1) × rate < cash.
  for (const [rate, cash] of [['0.0365', 1], ['0.0365', 777], ['1.23456789', 99_999], ['0.00012345', 5_000]]) {
    const c = fx.cashQuote({ from: 'ZMW', to: 'USD', rate, feeBps: 0, feeMinimum: 0 }, cash).cost
    const scaled = fx.parseRate(rate)
    assert.ok(BigInt(c) * scaled >= BigInt(cash) * fx.RATE_SCALE, `${rate} ${cash} covers`)
    assert.ok(BigInt(c - 1) * scaled < BigInt(cash) * fx.RATE_SCALE, `${rate} ${cash} not over`)
  }
  assert.throws(() => fx.cashQuote({ from: 'ZMW', to: 'USD', rate: '0', feeBps: 0, feeMinimum: 0 }, 100))
  assert.throws(() => fx.cashQuote({ from: 'ZMW', to: 'USD', rate: '0.1', feeBps: 0, feeMinimum: 0 }, 0))
  assert.throws(() => fx.cashQuote({ from: 'ZMW', to: 'USD', rate: '0.1', feeBps: 0, feeMinimum: 0 }, 1.5))
  assert.throws(() => fx.cashQuote({ from: 'ZMW', to: 'USD', rate: '0.1', feeBps: 0, feeMinimum: 0 }, 100, -1))
})

test('ATM fee: fixed plus basis points, rounded up, integers only', () => {
  assert.equal(fx.atmFeeOf(null, 100_000), 0)
  assert.equal(fx.atmFeeOf({ fixed: 1500, bps: 0 }, 100_000), 1500)
  assert.equal(fx.atmFeeOf({ fixed: 0, bps: 50 }, 100_001), 501) // 0.5% of 100 001 = 500.005 → 501
  assert.equal(fx.atmFeeOf({ fixed: 200, bps: 100 }, 250_000), 2700)
  assert.equal(fx.inverseRate('0.05'), '20')
})
