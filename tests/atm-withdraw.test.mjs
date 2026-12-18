import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const a = await import('../src/lib/atm.ts')

test('note steps per currency', () => {
  assert.equal(a.noteStep('ZMW'), 10)
  assert.equal(a.noteStep('USD'), 5)
  assert.equal(a.noteStep('GBP'), 5)
  assert.equal(a.noteStep('CHF'), 10)
})

test('planCash: fewest notes from what the machine holds, in any currency', () => {
  const usd = { 100: 2, 50: 10, 20: 10, 10: 10, 5: 10 }
  assert.deepEqual(a.planCash('USD', 285, usd), { 100: 2, 50: 1, 20: 1, 10: 1, 5: 1 })
  assert.deepEqual(a.planCash('USD', 400, usd), { 100: 2, 50: 4, 20: 0, 10: 0, 5: 0 }, 'only two $100 notes')
  assert.equal(a.planCash('USD', 7, usd), null, 'not a multiple of $5')
  assert.equal(a.planCash('USD', 0, usd), null)
  assert.equal(a.planCash('USD', 5000, usd), null, 'more than the machine holds')
  assert.deepEqual(a.planCash('USD', 60, { 50: 5, 20: 5 }), { 100: 0, 50: 0, 20: 3, 10: 0, 5: 0 }, 'greedy would fail ($50 + $10 missing); exact search finds 3 × $20')
  assert.deepEqual(a.planCash('USD', 60, usd, [20]), { 100: 0, 50: 0, 20: 3, 10: 0, 5: 0 }, 'only the chosen notes')
  assert.equal(a.planCash('USD', 100, { 5: 30 }, [5], 10), null, 'over the dispenser note limit')
  assert.deepEqual(a.planCash('ZMW', 270, { 200: 1, 50: 1, 20: 1 }), { 200: 1, 100: 0, 50: 1, 20: 1, 10: 0 })
})

test('cashOptions: distinct mixes, fewest first', () => {
  const eur = { 200: 5, 100: 5, 50: 5, 20: 10, 10: 10, 5: 10 }
  const opts = a.cashOptions('EUR', 200, eur)
  assert.ok(opts.length >= 3 && opts.length <= 5)
  assert.deepEqual(opts[0], { 200: 1, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0 })
  assert.equal(new Set(opts.map(o => JSON.stringify(o))).size, opts.length)
  for (const o of opts) assert.equal(Object.entries(o).reduce((s, [d, c]) => s + Number(d) * c, 0), 200)
})

test('chosenCashProblem checks the banknotes of the currency, the total and the stock', () => {
  const gbp = { 50: 2, 20: 5, 10: 5, 5: 5 }
  assert.equal(a.chosenCashProblem('GBP', { 50: 1, 20: 2, 10: 1 }, 100, gbp), null)
  assert.match(a.chosenCashProblem('GBP', { 100: 1 }, 100, gbp), /£50/)
  assert.match(a.chosenCashProblem('GBP', { 50: 1 }, 100, gbp), /add up/)
  assert.match(a.chosenCashProblem('GBP', { 50: 3 }, 150, gbp), /enough £50/)
  assert.match(a.chosenCashProblem('GBP', { 20: 1.5 }, 30, gbp), /whole/)
  assert.match(a.chosenCashProblem('GBP', null, 30, gbp), /Choose/)
  assert.equal(a.describeCash('GBP', { 50: 1, 20: 2 }), '1 × £50 + 2 × £20')
})
