import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const a = await import('../src/lib/atm.ts')
const row = (position, currency, denomination, notes, capacity = 1000, status = 'in-service') => ({ id: position, position, currency, denomination, capacity, notes, status })

test('cassettes: notes per currency, values, payable currencies', () => {
  const c = [row('C1', 'ZMW', 100, 10), row('C2', 'ZMW', 100, 5, 1000, 'fault'), row('C3', 'USD', 20, 50), row('C4', 'EUR', 50, 0)]
  assert.deepEqual(a.notesIn(c, 'ZMW'), { 200: 0, 100: 15, 50: 0, 20: 0, 10: 0 })
  assert.deepEqual(a.notesIn(c, 'ZMW', true), { 200: 0, 100: 10, 50: 0, 20: 0, 10: 0 }, 'a faulty cassette is not dispensable')
  assert.deepEqual(a.cassetteValues(c), { ZMW: 150_000, USD: 100_000, EUR: 0 })
  assert.deepEqual(a.payableCurrencies(c), ['ZMW', 'USD'])
  assert.deepEqual(a.cassettesOf({ cassettes: [{ position: 'X', currency: 'BWP', denomination: 10, notes: 1 }, { position: 'Y', currency: 'ZAR', denomination: 50, notes: -1 }] }), [])
})

test('cassettes: payouts take from in-service cassettes, fullest first, never more than they hold', () => {
  const c = [row('C1', 'ZMW', 100, 10), row('C2', 'ZMW', 100, 30), row('C3', 'ZMW', 100, 99, 1000, 'fault')]
  const after = a.moveNotes(c, 'ZMW', { 100: 35 }, 'remove')
  assert.deepEqual(after.map(r => r.notes), [5, 0, 99])
  assert.throws(() => a.moveNotes(c, 'ZMW', { 100: 41 }, 'remove'), /NOT_ENOUGH_NOTES/)
  assert.throws(() => a.moveNotes(c, 'ZMW', { 30: 1 }, 'remove'), /no 30 note/)
  assert.throws(() => a.moveNotes(c, 'ZMW', { 100: 1.5 }, 'remove'), /not valid/)
  assert.deepEqual(c.map(r => r.notes), [10, 30, 99], 'the input is not changed')
})

test('cassettes: deposits fill the emptiest in-service cassette, overflow stays booked, unknown notes go to a bin row', () => {
  const c = [row('C1', 'ZMW', 50, 990), row('C2', 'ZMW', 50, 995)]
  assert.deepEqual(a.moveNotes(c, 'ZMW', { 50: 12 }, 'add').map(r => r.notes), [1000, 997])
  assert.deepEqual(a.moveNotes(c, 'ZMW', { 50: 20 }, 'add').map(r => r.notes), [1005, 1000], 'what does not fit stays booked in a full cassette')
  const bin = a.moveNotes(c, 'USD', { 20: 3 }, 'add')
  assert.equal(bin.length, 3); assert.deepEqual({ ...bin[2], id: undefined }, { id: undefined, position: 'BIN-USD-20', currency: 'USD', denomination: 20, capacity: 0, notes: 3, status: 'removed' })
  assert.equal(a.valueMinor({ 200: 2, 10: 1 }), 41_000)
})
