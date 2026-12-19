import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import './helpers/ts-resolve.mjs'

const i18n = await import('../src/components/atm/i18n.ts')
const langs = Object.keys(i18n.LANGUAGES)

test('every string is translated into every language, keeping its placeholders', () => {
  for (const en of i18n.TRANSLATED) {
    const holes = (en.match(/\{\w+\}/g) ?? []).sort()
    for (const l of langs) {
      const out = i18n.translate(l, en)
      assert.ok(out.trim().length > 0, `${l}: ${en}`)
      assert.deepEqual((out.match(/\{\w+\}/g) ?? []).sort(), holes, `${l} keeps placeholders in "${en}"`)
    }
  }
})

test('placeholders are filled; unknown text stays English', () => {
  assert.equal(i18n.translate('fr', 'What would you like to do, {name}?', { name: 'Ada' }), 'Que souhaitez-vous faire, Ada ?')
  assert.equal(i18n.translate('af', 'STEP {n} OF 4', { n: 2 }), 'STAP 2 VAN 4')
  assert.equal(i18n.translate('pt', 'Not in the dictionary'), 'Not in the dictionary')
  assert.equal(i18n.isLang('zu'), true); assert.equal(i18n.isLang('xx'), false)
  assert.deepEqual(langs.filter(l => i18n.LANGUAGES[l].draft), ['bem', 'ny', 'zu'])
})

test('every text the ATM screen asks to translate has a translation', () => {
  const src = readFileSync(new URL('../src/components/atm/AtmKiosk.tsx', import.meta.url), 'utf8')
  const used = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1].replace(/\\'/g, "'"))
  assert.ok(used.length > 40)
  const missing = [...new Set(used)].filter(u => !i18n.TRANSLATED.includes(u))
  assert.deepEqual(missing, [])
  // Screen titles and menu labels are translated where they are shown.
  for (const label of ['Cash withdrawal', 'Cash deposit', 'Balance inquiry', 'Mini statement', 'Send money', 'Secure session', 'Transaction complete', 'Review transaction', 'Secure transaction']) assert.ok(i18n.TRANSLATED.includes(label), label)
})
