import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const d = await import('../src/lib/devices.ts')

test('devices: trust rules, readable names, device ids', () => {
  const now = Date.parse('2026-12-18T10:00:00Z')
  assert.equal(d.deviceTrusted({ status: 'trusted' }, now, {}), true)
  assert.equal(d.deviceTrusted({ status: 'revoked', firstSeenAt: '2020-01-01T00:00:00Z' }, now, {}), false)
  assert.equal(d.deviceTrusted({ status: 'new', firstSeenAt: '2026-12-18T00:00:00Z' }, now, {}), false)       // 10 hours old
  assert.equal(d.deviceTrusted({ status: 'new', firstSeenAt: '2026-12-17T09:59:00Z' }, now, {}), true)        // a day old
  assert.equal(d.deviceTrusted({ status: 'new', firstSeenAt: '2026-12-18T00:00:00Z' }, now, { NEW_DEVICE_HOURS: '6' }), true)
  assert.equal(d.deviceTrusted(null, now, {}), false)
  assert.equal(d.newDeviceHours({ NEW_DEVICE_HOURS: '999' }), 24)
  assert.equal(d.describeAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'), 'Chrome on Android')
  assert.equal(d.describeAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari on iPhone')
  assert.equal(d.describeAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'), 'Edge on Windows')
  assert.equal(d.describeAgent(null), 'Browser on unknown system')
  const id = d.newDeviceId()
  assert.ok(d.validDeviceId(id)); assert.equal(d.validDeviceId('x'), false); assert.equal(d.validDeviceId(id.toUpperCase()), false)
})
