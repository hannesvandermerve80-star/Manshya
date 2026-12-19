import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const hal = await import('../src/components/atm/hal.ts')

/** A fake agent: `script(cmd)` returns the reply (and events to emit after it). */
function fakeAgent(script) {
  const sent = []
  const connect = () => {
    const s = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, close() { s.readyState = 3; s.onclose?.() },
      send(raw) {
        const m = JSON.parse(raw); sent.push(m)
        const { reply, events = [], silent } = script(m) ?? {}
        if (silent) return
        setTimeout(() => { s.onmessage?.({ data: JSON.stringify({ id: m.id, ...reply }) }); for (const e of events) setTimeout(() => s.onmessage?.({ data: JSON.stringify(e) }), 5) }, 1)
      } }
    setTimeout(() => { s.readyState = 1; s.onopen?.() }, 1)
    return s
  }
  return { connect, sent }
}
const mk = (script, o = {}) => { const a = fakeAgent(script); return { h: hal.bridgeHal('ws://127.0.0.1:7801', { connect: a.connect, commandTimeoutMs: 80, presentTimeoutMs: 60, ...o }), sent: a.sent } }

test('bridge only on this machine', () => {
  assert.equal(hal.bridgeUrlAllowed('ws://127.0.0.1:7801'), true)
  assert.equal(hal.bridgeUrlAllowed('ws://localhost:7801'), true)
  assert.equal(hal.bridgeUrlAllowed('ws://10.0.0.5:7801'), false)
  assert.equal(hal.bridgeUrlAllowed('ws://127.0.0.1.evil.com'), false)
  assert.equal(hal.bridgeUrlAllowed('http://127.0.0.1'), false)
  assert.throws(() => hal.bridgeHal('ws://atm-host:7801'), /this machine/)
})

test('paid: dispense, present, items taken', async () => {
  const { h, sent } = mk(m => m.cmd === 'present' ? { reply: { ok: true }, events: [{ event: 'itemsTaken' }] } : { reply: { ok: true } })
  assert.deepEqual(await h.dispenseCash({ 100: 2 }, 'USD'), { result: 'paid' })
  assert.deepEqual(sent.map(m => m.cmd), ['dispense', 'present'])
  assert.deepEqual([sent[0].v, sent[0].currency, sent[0].notes], [1, 'USD', { 100: 2 }])
})

test('not paid only when the agent says nothing left the cassettes', async () => {
  assert.deepEqual(await mk(() => ({ reply: { ok: false, outcome: 'not-dispensed', error: 'not enough notes' } })).h.dispenseCash({ 20: 1 }, 'ZMW'), { result: 'not-paid', detail: 'not enough notes' })
  assert.equal((await mk(() => ({ reply: { ok: false, error: 'jam' } })).h.dispenseCash({ 20: 1 }, 'ZMW')).result, 'unknown')
})

test('unknown: present fails, the device stops answering, or the notes are not taken (retracted)', async () => {
  assert.match((await mk(m => m.cmd === 'present' ? { reply: { ok: false, error: 'shutter' } } : { reply: { ok: true } }).h.dispenseCash({ 20: 1 }, 'ZMW')).detail, /present: shutter/)
  assert.match((await mk(m => (m.cmd === 'dispense' ? { silent: true } : { reply: { ok: true } })).h.dispenseCash({ 20: 1 }, 'ZMW')).detail, /dispense: timeout/)
  const { h, sent } = mk(() => ({ reply: { ok: true } }))
  const r = await h.dispenseCash({ 20: 1 }, 'ZMW')
  assert.deepEqual(r, { result: 'unknown', detail: 'notes not taken; retracted' })
  assert.deepEqual(sent.map(m => m.cmd), ['dispense', 'present', 'retract'])
})

test('not paid when the bridge cannot be reached before anything is sent', async () => {
  const h = hal.bridgeHal('ws://127.0.0.1:7801', { connect: () => { const s = { readyState: 0, send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null }; setTimeout(() => s.onerror?.(), 1); return s } })
  assert.equal((await h.dispenseCash({ 20: 1 }, 'ZMW')).result, 'not-paid')
})

test('status, cash-in and print through the bridge', async () => {
  const { h, sent } = mk(m => ({ status: { reply: { ok: true, data: { cdm: 'ok', cim: 'ok', ptr: 'paper-low' } } }, cashInStart: { reply: { ok: true } }, cashIn: { reply: { ok: true, data: { 100: 3 } } }, print: { reply: { ok: true } } })[m.cmd])
  assert.deepEqual(await h.status(), { online: true, cdm: 'ok', cim: 'ok', ptr: 'paper-low' })
  assert.deepEqual(await h.acceptNotes('ZMW'), { 100: 3 })
  await h.print(['x'.repeat(60)])
  assert.equal(sent.at(-1).lines[0].length, 48)
})

test('runtime contract: true paid, false not paid, an exception unknown', async () => {
  assert.equal((await hal.runtimeHal({ dispense: async () => true }).dispenseCash({}, 'ZMW')).result, 'paid')
  assert.equal((await hal.runtimeHal({ dispense: async () => false }).dispenseCash({}, 'ZMW')).result, 'not-paid')
  assert.equal((await hal.runtimeHal({ dispense: async () => { throw new Error('comms') } }).dispenseCash({}, 'ZMW')).result, 'unknown')
})

test('simulator outcomes can be set for testing', async () => {
  assert.equal((await hal.simulatorHal(() => ({ delayMs: 0 })).dispenseCash({}, 'ZMW')).result, 'paid')
  assert.equal((await hal.simulatorHal(() => ({ delayMs: 0, dispense: 'unknown' })).dispenseCash({}, 'ZMW')).result, 'unknown')
  assert.equal((await hal.simulatorHal(() => ({ delayMs: 0, dispense: 'bogus' })).dispenseCash({}, 'ZMW')).result, 'paid')
  assert.equal(hal.simulatorHal().simulated, true)
})
