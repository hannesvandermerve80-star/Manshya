import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const m = await import('../src/lib/market.ts')

test('market: both countries, no South African licence claimed', () => {
  assert.deepEqual(m.MARKETS, ['ZA', 'ZM'])
  assert.equal(m.MARKET_INFO.ZM.regulator, 'Licensed by the Bank of Zambia.')
  assert.ok(!/licensed/i.test(m.MARKET_INFO.ZA.regulator), 'no South African licence is claimed by default')
  assert.match(m.BOTH_REGULATORS, /^In Zambia, Manshya is licensed by the Bank of Zambia\. In South Africa, banking services are subject to regulatory approval\.$/)
  assert.equal(m.MARKET_INFO.ZA.currency, 'ZAR'); assert.equal(m.MARKET_INFO.ZM.symbol, 'K')
  assert.equal(m.MARKET_INFO.ZA.provinces.length, 9); assert.equal(m.MARKET_INFO.ZM.provinces.length, 10)
})

test('market: guesses, currency mapping, contact fallbacks', () => {
  assert.equal(m.guessMarket('Africa/Johannesburg'), 'ZA')
  assert.equal(m.guessMarket('Africa/Lusaka'), 'ZM')
  assert.equal(m.guessMarket(undefined), 'ZM')
  assert.equal(m.marketForCurrency('ZAR').code, 'ZA'); assert.equal(m.marketForCurrency('ZMW').code, 'ZM'); assert.equal(m.marketForCurrency(null).code, 'ZM')
  assert.equal(m.MARKET_INFO.ZA.phone, m.MARKET_INFO.ZM.phone, 'without NEXT_PUBLIC_ZA_PHONE both show the Zambian number')
  assert.equal(m.phonesText(), '+260 955 548 500')
  assert.equal(m.MARKET_INFO.ZM.tel, '+260955548500')
  assert.equal(m.notYetText(m.MARKET_INFO.ZM), null)
  assert.match(m.notYetText(m.MARKET_INFO.ZA), /^In South Africa, loans, debit cards, .* and mobile money payouts are not available yet\./)
  assert.equal(m.isMarket('ZA'), true); assert.equal(m.isMarket('US'), false)
})

test('market: public pages show no fixed kwacha amounts (they follow the country switch)', async () => {
  const { readFile, readdir } = await import('node:fs/promises')
  const files = ['src/components/manshya/App.tsx', 'src/components/manshya/FxExchange.tsx', ...(await readdir('src/components/manshya/motion')).map(f => `src/components/manshya/motion/${f}`)]
  // Allowed: the Zambian loan range in the source list (replaced per country by marketItems).
  const fixed = /\+K \d|>K \{|>K \d|`K \$\{|'K '|">ZMW<|1 ZMW =|\(ZMW\)/
  for (const f of files) {
    const lines = (await readFile(f, 'utf8')).split('\n')
    lines.forEach((l, i) => assert.ok(!fixed.test(l), `${f}:${i + 1} has a fixed kwacha amount`))
  }
})
