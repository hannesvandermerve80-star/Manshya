import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import './helpers/ts-resolve.mjs'

/**
 * The application's money calculations against independent expected results (tests/golden/financial-vectors.json,
 * written by scripts/golden/generate.py with exact decimal arithmetic from the stated rules, not from this code).
 */
const v = JSON.parse(readFileSync(new URL('./golden/financial-vectors.json', import.meta.url), 'utf8'))
const fx = await import('../src/lib/fx-rates.ts')
const { loanInstalment } = await import('../src/lib/loans.ts')
const { monthlyInterest } = await import('../src/lib/interest.ts')
const mismatches = (name, rows, actualOf) => {
  const bad = []
  for (const r of rows) { const a = actualOf(r); if (JSON.stringify(a) !== JSON.stringify(r.expected)) bad.push({ input: { ...r, expected: undefined }, expected: r.expected, actual: a }) }
  assert.deepEqual(bad.slice(0, 5), [], `${name}: ${bad.length} of ${rows.length} differ from the independent results`)
  assert.ok(rows.length >= 100, `${name}: only ${rows.length} vectors`)
}

test('currency conversion quotes (fee rounded up, amount received rounded down)', () => {
  mismatches('fxQuote', v.fxQuote, r => { const q = fx.quote({ from: 'ZMW', to: 'ZAR', rate: r.rate, feeBps: r.feeBps, feeMinimum: r.feeMinimum }, r.sendAmount); return { fee: q.fee, debitAmount: q.debitAmount, receiveAmount: q.receiveAmount } })
})
test('foreign cash quotes at ATMs (cost rounded up so the bank never sells below the rate)', () => {
  mismatches('cashQuote', v.cashQuote, r => { const q = fx.cashQuote({ from: 'ZMW', to: 'USD', rate: r.rate, feeBps: r.feeBps, feeMinimum: r.feeMinimum }, r.cashAmount, r.atmFee); return { cost: q.cost, fxFee: q.fxFee, atmFee: q.atmFee, debitAmount: q.debitAmount } })
})
test('inverse rates shown to customers (rounded half up to 8 decimals)', () => {
  mismatches('inverseRate', v.inverseRate, r => fx.inverseRate(r.rate))
})
test('ATM fees (fixed plus basis points rounded up)', () => {
  mismatches('atmFee', v.atmFee, r => fx.atmFeeOf({ fixed: r.fixed, bps: r.bps }, r.base))
})
test('loan instalments (annuity, rounded up to the ngwee)', () => {
  mismatches('loanInstalment', v.loanInstalment, r => loanInstalment(r.principal, r.termMonths, r.yearlyRatePct))
})
test('savings interest (daily closing balances, rounded down)', () => {
  const DAY = 86_400_000, start = Date.UTC(2026, 10, 1) - 2 * 3_600_000
  mismatches('monthlyInterest', v.monthlyInterest, r => monthlyInterest(r.opening, r.rows.map(x => ({ at: start + x.day * DAY + 3_600_000, balanceAfter: x.balanceAfter })), start, r.days, r.ratePct))
})
