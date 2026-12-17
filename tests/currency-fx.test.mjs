import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const cur = await import('../src/lib/currency.ts')
const fx = await import('../src/lib/fx-rates.ts')
const { formatMoney } = await import('../src/lib/money.ts')

test('currencies: formatting, defaults for old records, jurisdictions and allowed currencies', () => {
  assert.equal(formatMoney(125_050), 'K 1,250.50')
  assert.equal(formatMoney(125_050, 'ZAR'), 'R 1,250.50')
  assert.equal(cur.formatAmount(5, 'ZMW'), 'K 0.05')
  assert.equal(cur.currencyOf(undefined), 'ZMW'); assert.equal(cur.currencyOf('USD'), 'ZMW'); assert.equal(cur.currencyOf('ZAR'), 'ZAR')
  assert.equal(cur.jurisdictionOf(null), 'ZM')
  assert.deepEqual(cur.allowedCurrencies('ZM', {}), ['ZMW'])
  assert.deepEqual(cur.allowedCurrencies('ZA', {}), ['ZAR'])
  assert.deepEqual(cur.allowedCurrencies('ZM', { ACCOUNT_CURRENCIES_ZM: 'zmw, ZAR, USD, ZAR' }), ['ZMW', 'ZAR'])
  assert.deepEqual(cur.allowedCurrencies('ZA', { ACCOUNT_CURRENCIES_ZA: 'USD' }), ['ZAR'])
  assert.equal(cur.moneySetting('TRANSFER_LIMIT', 'ZAR', { ZMW: 20_000, ZAR: 15_000 }, {}), 1_500_000)
  assert.equal(cur.moneySetting('TRANSFER_LIMIT', 'ZAR', { ZMW: 20_000, ZAR: 15_000 }, { TRANSFER_LIMIT_ZAR: '9000.50' }), 900_050)
  assert.equal(cur.moneySetting('TRANSFER_LIMIT', 'ZMW', { ZMW: 20_000, ZAR: 15_000 }, { TRANSFER_LIMIT_ZMW: '-1' }), 2_000_000)
  assert.equal(cur.serviceCurrencyProblem('cash', 'ZMW'), null)
  assert.match(cur.serviceCurrencyProblem('card', 'ZAR'), /kwacha accounts only/)
})

test('exchange rates: parsing is exact (no floating point) and refuses anything unclear', () => {
  assert.equal(fx.parseRate('1.3625'), 136_250_000n)
  assert.equal(fx.parseRate('0.73394495'), 73_394_495n)
  assert.equal(fx.parseRate('12'), 1_200_000_000n)
  for (const bad of ['0', '0.0', '-1', '1.123456789', 'abc', '1e3', '', ' ', '01.5', '1234567.1', undefined, 1.5]) assert.equal(fx.parseRate(bad), null, String(bad))
  assert.equal(fx.formatRate(136_250_000n), '1.3625'); assert.equal(fx.formatRate(1_200_000_000n), '12')
  assert.equal(fx.fxTermsProblem({ from: 'ZAR', to: 'ZAR', rate: '1', feeBps: 0, feeMinimum: 0 }), 'Choose two different currencies.')
  assert.match(fx.fxTermsProblem({ from: 'ZAR', to: 'ZMW', rate: '1', feeBps: 1001, feeMinimum: 0 }), /basis points/)
  assert.equal(fx.fxTermsProblem({ from: 'ZAR', to: 'ZMW', rate: '1.3625', feeBps: 50, feeMinimum: 1000 }), null)
})

test('conversions match independently worked results: recipient rounded down, fee rounded up, minimum fee', () => {
  // R1,000.00 at 1.3625, 0.5% fee (R5.00) with a R10.00 minimum: fee R10.00, debit R1,010.00, credit K1,362.50.
  assert.deepEqual(fx.quote({ from: 'ZAR', to: 'ZMW', rate: '1.3625', feeBps: 50, feeMinimum: 1000 }, 100_000), { from: 'ZAR', to: 'ZMW', rate: '1.3625', sendAmount: 100_000, fee: 1000, debitAmount: 101_000, receiveAmount: 136_250 })
  // K3.33 at 0.73394495 = R2.44403668... -> R2.44 (244 cents); 0.75% of 333 = 2.4975 -> 3 ngwee.
  assert.deepEqual(fx.quote({ from: 'ZMW', to: 'ZAR', rate: '0.73394495', feeBps: 75, feeMinimum: 0 }, 333), { from: 'ZMW', to: 'ZAR', rate: '0.73394495', sendAmount: 333, fee: 3, debitAmount: 336, receiveAmount: 244 })
  // K50,000.00 at 0.7339 with 1%: fee K500.00; R36,695.00.
  const q = fx.quote({ from: 'ZMW', to: 'ZAR', rate: '0.7339', feeBps: 100, feeMinimum: 0 }, 5_000_000)
  assert.equal(q.fee, 50_000); assert.equal(q.receiveAmount, 3_669_500); assert.equal(q.debitAmount, 5_050_000)
  // No fee: debit equals the amount sent. 1 cent converts to 0 at a rate below 1 (the transfer refuses that).
  assert.equal(fx.quote({ from: 'ZAR', to: 'ZMW', rate: '1.3625', feeBps: 0, feeMinimum: 0 }, 100).debitAmount, 100)
  assert.equal(fx.quote({ from: 'ZMW', to: 'ZAR', rate: '0.5', feeBps: 0, feeMinimum: 0 }, 1).receiveAmount, 0)
  assert.throws(() => fx.quote({ from: 'ZAR', to: 'ZMW', rate: '1.3625', feeBps: 0, feeMinimum: 0 }, 0), /Invalid amount/)
  assert.throws(() => fx.quote({ from: 'ZAR', to: 'ZMW', rate: '999999', feeBps: 0, feeMinimum: 0 }, Number.MAX_SAFE_INTEGER), /too large/)
  assert.equal(fx.rateMaxAgeHours({}), 24); assert.equal(fx.rateMaxAgeHours({ FX_RATE_MAX_AGE_HOURS: '2' }), 2); assert.equal(fx.rateMaxAgeHours({ FX_RATE_MAX_AGE_HOURS: '999' }), 24)
})
