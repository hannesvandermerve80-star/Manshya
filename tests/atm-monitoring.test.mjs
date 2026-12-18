import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const m = await import('../src/lib/atm-monitoring.ts')
const now = Date.parse('2026-12-18T10:00:00Z')
const since = '2026-12-17T22:00:00.000Z'

test('ATM monitoring: connection, cash level, today\'s figures and what needs attention', () => {
  assert.equal(m.connectionOf('2026-12-18T09:59:00Z', now), 'online')
  assert.equal(m.connectionOf('2026-12-18T09:50:00Z', now), 'late')
  assert.equal(m.connectionOf(null, now), 'offline')
  const k = (position, denomination, notes, capacity = 100, status = 'in-service', currency = 'ZMW') => ({ position, currency, denomination, capacity, notes, status })
  assert.equal(m.levelOf([]), 'Empty')
  assert.equal(m.levelOf([k('C1', 100, 0)]), 'Empty')
  assert.equal(m.levelOf([k('C1', 100, 30, 1000)]), 'Low')                  // under 20% of capacity
  assert.equal(m.levelOf([k('C1', 100, 30), k('C2', 10, 5)]), 'Low')       // a cassette under 20 notes
  assert.equal(m.levelOf([k('C1', 100, 30), k('C2', 200, 20)]), 'OK')
  assert.equal(m.levelOf([k('C1', 100, 30), k('C2', 200, 0, 100, 'fault')]), 'OK', 'a faulty cassette does not make the level low')
  assert.deepEqual(m.cassetteAlerts([k('C1', 100, 30), k('C2', 200, 0, 100, 'fault'), k('C3', 50, 0), k('C4', 20, 10, 100, 'in-service', 'USD')]).map(a => `${a.position}:${a.issue}`), ['C2:fault', 'C3:empty', 'C4:low'])
  const terminals = [
    { id: 1, terminalId: 'MAN-1', status: 'online', lastHeartbeatAt: '2026-12-18T09:59:30Z', cassettes: [k('C1', 100, 40), k('C2', 200, 30), k('C3', 20, 50, 100, 'in-service', 'USD')] },
    { id: 2, terminalId: 'MAN-2', status: 'online', lastHeartbeatAt: '2026-12-18T08:00:00Z', cassettes: [k('C1', 20, 5)] },
  ]
  const txs = [
    { terminal: 1, type: 'withdrawal', status: 'completed', amount: 50_000, createdAt: '2026-12-18T07:00:00Z' },
    { terminal: { id: 1 }, type: 'cash-code', status: 'completed', amount: 20_000, createdAt: '2026-12-18T08:00:00Z' },
    { terminal: 1, type: 'withdrawal', status: 'completed', amount: 99_000, createdAt: '2026-12-17T20:00:00Z' }, // yesterday
    { terminal: 1, type: 'deposit', status: 'completed', amount: 10_000, createdAt: '2026-12-18T09:00:00Z' },
    { terminal: 1, type: 'withdrawal', status: 'reversed', amount: 5_000, createdAt: '2026-12-18T09:10:00Z' },
    { terminal: 2, type: 'withdrawal', status: 'unconfirmed', amount: 3_000, createdAt: '2026-12-16T09:00:00Z' }, // open, any age
  ]
  const [a, b] = m.summarise(terminals, txs, since, now)
  assert.deepEqual([a.paidOut, a.paidOutCount, a.deposits, a.depositCount, a.failed, a.open, a.values, a.level, a.connection], [70_000, 2, 10_000, 1, 1, 0, { ZMW: 1_000_000, USD: 100_000 }, 'OK', 'online'])
  assert.deepEqual([b.open, b.level, b.connection], [1, 'Low', 'offline'])
  const todo = m.attention([a, b])
  assert.equal(todo.length, 1); assert.equal(todo[0].row.terminalId, 'MAN-2'); assert.deepEqual(todo[0].issues, ['1 payout to settle', 'offline', 'C1 (ZMW 20) low'])
})
