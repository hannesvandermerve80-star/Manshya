import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const { buildStatements, dayStart } = await import('../src/lib/financial-statements.ts')

const j = (at, ...lines) => lines.map(([code, debit, credit]) => ({ code, debit, credit, at }))
test('financial statements: worked example, period cut-off, balance check, currency books', () => {
  const lines = [
    // 1 Jan: K1,000 cash deposit (vault 1010 / Everyday deposits 2010).
    ...j('2026-01-01T08:00:00.000Z', ['1010', 100_000, 0], ['2010', 0, 100_000]),
    // 5 Jan: K25 fee charged to the customer.
    ...j('2026-01-05T08:00:00.000Z', ['2010', 2_500, 0], ['4100', 0, 2_500]),
    // 1 Feb: K10 savings interest paid.
    ...j('2026-02-01T08:00:00.000Z', ['5100', 1_000, 0], ['2020', 0, 1_000]),
    // 1 Mar: after the period end, ignored.
    ...j('2026-03-01T08:00:00.000Z', ['1010', 50_000, 0], ['2010', 0, 50_000]),
  ]
  const s = buildStatements('ZMW', lines, dayStart('2026-01-02'), dayStart('2026-03-01'))
  // Income statement covers 2 Jan to 28 Feb: the fee and the interest.
  assert.deepEqual(s.income.map(r => [r.code, r.amount]), [['4100', 2_500]])
  assert.deepEqual(s.expenses.map(r => [r.code, r.amount]), [['5100', 1_000]])
  assert.equal(s.netIncome, 1_500)
  // Balance sheet at 1 Mar 00:00 (Lusaka): includes 1 Jan, excludes 1 Mar 08:00 UTC.
  assert.deepEqual(s.assets.map(r => [r.code, r.amount]), [['1010', 100_000]])
  assert.deepEqual(s.liabilities.map(r => [r.code, r.amount]), [['2010', 97_500], ['2020', 1_000]])
  assert.equal(s.currentEarnings, 1_500)
  assert.equal(s.totalAssets, 100_000); assert.equal(s.totalLiabilities + s.totalEquity + s.currentEarnings, 100_000)
  assert.equal(s.balanced, true)
  // An unbalanced ledger is reported as such.
  assert.equal(buildStatements('ZMW', [...lines, { code: '1010', debit: 1, credit: 0, at: '2026-01-01T09:00:00.000Z' }], dayStart('2026-01-01'), dayStart('2026-03-01')).balanced, false)
  // The rand book lists only rand accounts: rand banknotes for South African ATMs (vault, cassettes), but no teller
  // drawers, mobile money or loans; and dayStart is midnight UTC+2.
  const zar = buildStatements('ZAR', lines, dayStart('2026-01-01'), dayStart('2026-12-31')).assets.map(r => r.code)
  assert.ok(['1011', '1040', '1200'].every(c => !zar.includes(c)))
  assert.equal(dayStart('2026-03-01'), '2026-02-28T22:00:00.000Z')
})
