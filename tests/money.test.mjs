import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'
const { parseKwacha, luhnCheckDigit, isValidAccountNumber, formatMoney, maskName } = await import('../src/lib/money.ts')

test('parseKwacha converts to whole ngwee and rejects bad input', () => {
  assert.equal(parseKwacha('250.50'), 25050)
  assert.equal(parseKwacha('1,250'), 125000)
  assert.equal(parseKwacha('0.05'), 5)
  for (const bad of ['', '0', '-5', '1.234', 'abc', '1e5', '99999999999', null, undefined]) assert.equal(parseKwacha(bad), null, String(bad))
})
test('account numbers carry a Luhn check digit', () => {
  const body = '10123456789'
  const number = `${body}${luhnCheckDigit(body)}`
  assert.equal(number.length, 12)
  assert.ok(isValidAccountNumber(number))
  const typo = number.slice(0, 5) + String((Number(number[5]) + 1) % 10) + number.slice(6)
  assert.equal(isValidAccountNumber(typo), false)
  assert.equal(isValidAccountNumber('201234567890'), false)
})
test('formatMoney and maskName', () => {
  assert.match(formatMoney(150000), /1,500\.00/)
  assert.equal(maskName('Mary Banda'), 'Mary B.')
  assert.equal(maskName(''), 'Manshya customer')
})
