import test from 'node:test'
import assert from 'node:assert/strict'
import { openWork, queuesFor } from '../src/components/admin/work-queue.ts'

// A stand-in for Payload: every collection exists; count() answers from `answers` (a number, or an error to throw).
const fakePayload = answers => {
  const calls = []
  return {
    calls,
    collections: new Proxy({}, { get: () => ({}) }),
    count: async ({ collection, where, overrideAccess }) => {
      calls.push({ collection, where, overrideAccess })
      const a = answers[collection] ?? 0
      if (a instanceof Error) throw a
      return { totalDocs: a }
    },
  }
}
const all = () => true
const forbidden = Object.assign(new Error('You are not allowed to perform this action.'), { status: 403, name: 'Forbidden' })

test('each queue is shown only to the roles that act on it; a super admin sees all', () => {
  const keys = role => queuesFor(role).map(q => q.key).sort()
  assert.deepEqual(keys('support'), ['support'])
  assert.ok(keys('compliance').includes('hits') && keys('compliance').includes('risk') && !keys('compliance').includes('withdrawals'))
  assert.ok(!keys('operations').includes('hits') && keys('operations').includes('debits'))
  assert.deepEqual(keys('hr'), [])
  assert.deepEqual(keys(null), [])
  assert.ok(keys('super-admin').length >= keys('operations').length + 2)
})

test('counts are read with the staff member\'s own access', async () => {
  const p = fakePayload({})
  await openWork(p, { id: 1 }, 'operations', all)
  assert.ok(p.calls.length > 0 && p.calls.every(c => c.overrideAccess === false))
})

test('compliance is not counted on approved loans, which only operations can pay out', async () => {
  const p = fakePayload({})
  await openWork(p, { id: 1 }, 'compliance', all)
  assert.deepEqual(p.calls.find(c => c.collection === 'loan-applications').where, { status: { in: ['submitted', 'in-review'] } })
  const ops = fakePayload({})
  await openWork(ops, { id: 2 }, 'operations', all)
  assert.deepEqual(ops.calls.find(c => c.collection === 'loan-applications').where, { status: { in: ['submitted', 'in-review', 'approved'] } })
})

test('a failed count is kept as unreadable, never turned into an empty queue; a refusal leaves the queue out', async () => {
  const items = await openWork(fakePayload({ 'screening-hits': new Error('database is locked'), 'risk-flags': forbidden }), { id: 1 }, 'compliance', all)
  const hits = items.find(i => i.key === 'hits')
  assert.ok(hits, 'the sanctions queue must still be listed when its count fails')
  assert.equal(hits.count, null)
  assert.equal(items.find(i => i.key === 'risk'), undefined)
})

test('a queue is left out when the staff member cannot read its collection', async () => {
  const items = await openWork(fakePayload({}), { id: 1 }, 'compliance', slug => slug !== 'screening-hits')
  assert.equal(items.find(i => i.key === 'hits'), undefined)
})
