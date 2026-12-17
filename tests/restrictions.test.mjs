import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const { combine, restrictionRefusal } = await import('../src/lib/restrictions.ts')

test('restrictions: each kind blocks its direction; corrections and captures of earlier card authorisations still post', () => {
  assert.deepEqual(combine([]), { noDebits: false, noCredits: false })
  assert.deepEqual(combine(['no-debits']), { noDebits: true, noCredits: false })
  assert.deepEqual(combine(['no-credits', 'no-debits']), { noDebits: true, noCredits: true })
  assert.deepEqual(combine(['no-movement']), { noDebits: true, noCredits: true })
  const debits = combine(['no-debits']), credits = combine(['no-credits'])
  for (const type of ['transfer-out', 'withdrawal', 'payment', 'fee', 'loan-repayment']) assert.match(restrictionRefusal(debits, 'debit', type), /restricted/, type)
  assert.match(restrictionRefusal(debits, 'debit', 'card-purchase'), /restricted/)
  assert.equal(restrictionRefusal(debits, 'debit', 'card-purchase', true), null)
  assert.equal(restrictionRefusal(debits, 'credit', 'deposit'), null)
  for (const type of ['reversal', 'adjustment']) { assert.equal(restrictionRefusal(debits, 'debit', type), null); assert.equal(restrictionRefusal(credits, 'credit', type), null) }
  assert.match(restrictionRefusal(credits, 'credit', 'transfer-in'), /cannot receive/)
  assert.equal(restrictionRefusal(credits, 'debit', 'transfer-out'), null)
})
