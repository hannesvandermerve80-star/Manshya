import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const atm = await import('../src/lib/atm.ts')
const full = { 10: 100, 20: 100, 50: 100, 100: 100, 200: 100 }
const value = p => atm.notesValue(p)

test('note planning: K10 to K200, fewest notes, exact within cassettes and the dispenser limit', () => {
  assert.deepEqual(atm.DENOMINATIONS, [200, 100, 50, 20, 10])
  // K580 with everything loaded: 2×200 + 1×100 + 1×50 + 1×20 + 1×10 = 6 notes.
  const p = atm.planNotes(580, full, atm.DENOMINATIONS, 40)
  assert.deepEqual(atm.toNotes(p), { '10': 1, '20': 1, '50': 1, '100': 1, '200': 2 })
  // Without K10s, K60 is 3×20 (not 50 + 10).
  assert.deepEqual(atm.toNotes(atm.planNotes(60, { ...full, 10: 0 }, atm.DENOMINATIONS, 40)), { '10': 0, '20': 3, '50': 0, '100': 0, '200': 0 })
  // A greedy plan would fail on K60 with one K50 and three K20s; the exact plan finds 3×20.
  assert.deepEqual(atm.toNotes(atm.planNotes(60, { 50: 1, 20: 3 }, atm.DENOMINATIONS, 40)), { '10': 0, '20': 3, '50': 0, '100': 0, '200': 0 })
  // Cassette counts are respected: only two K200s loaded for K1,000 means 2×200 + 6×100.
  assert.deepEqual(atm.toNotes(atm.planNotes(1000, { ...full, 200: 2 }, atm.DENOMINATIONS, 40)), { '10': 0, '20': 0, '50': 0, '100': 6, '200': 2 })
  // The customer's denominations only.
  assert.deepEqual(atm.toNotes(atm.planNotes(300, full, [50], 40)), { '10': 0, '20': 0, '50': 6, '100': 0, '200': 0 })
  assert.equal(atm.planNotes(30, full, [20], 40), null)
  // Dispenser limit: K1,000 in K20s is 50 notes, over a 40-note limit.
  assert.equal(atm.planNotes(1000, full, [20], 40), null)
  assert.equal(atm.planNotes(15, full), null); assert.equal(atm.planNotes(0, full), null); assert.equal(atm.planNotes(100, {}), null)
})

test('note options and a chosen mix: payable, distinct, checked exactly', () => {
  const opts = atm.noteOptions(500, full, 40)
  assert.ok(opts.length >= 3 && opts.length <= 5)
  for (const o of opts) assert.equal(value(o), 500)
  assert.equal(new Set(opts.map(o => JSON.stringify(atm.toNotes(o)))).size, opts.length)
  assert.deepEqual(atm.toNotes(opts[0]), { '10': 0, '20': 0, '50': 0, '100': 1, '200': 2 }, 'fewest notes first')
  assert.ok(opts.some(o => o[50] === 10), 'all K50s is offered')
  assert.equal(atm.chosenNotesProblem({ '100': 3, '50': 4 }, 500, full, 40), null)
  assert.match(atm.chosenNotesProblem({ '100': 3 }, 500, full, 40), /do not add up/)
  assert.match(atm.chosenNotesProblem({ '200': 3 }, 600, { ...full, 200: 2 }, 40), /enough K200/)
  assert.match(atm.chosenNotesProblem({ '5': 100 }, 500, full, 40), /K10, K20, K50/)
  assert.match(atm.chosenNotesProblem({ '10': 1.5 }, 15, full, 40), /whole notes/)
  assert.match(atm.chosenNotesProblem({ '10': 50 }, 500, full, 40), /at most 40/)
  assert.match(atm.chosenNotesProblem(null, 500, full, 40), /Choose your notes/)
  // Stored cassette groups map both ways.
  assert.deepEqual(atm.cassetteOf({ notes20: 3, notes200: 1 }), { 200: 1, 100: 0, 50: 0, 20: 3, 10: 0 })
  assert.deepEqual(atm.cashFields({ 10: 2, 200: 1 }), { notes10: 2, notes20: 0, notes50: 0, notes100: 0, notes200: 1 })
})
