import test from 'node:test'
import assert from 'node:assert/strict'
import { banks, banksIn, checkBankDetails, countries } from '../src/lib/banks.ts'
import { isCashCodeFormat, newCashCode, withdrawalPinProblem, cashSendHours } from '../src/lib/cash-code.ts'

test('only Zambia and South Africa are offered, and every bank belongs to one of them', () => {
  assert.deepEqual(countries.map(c => c.code), ['ZM', 'ZA'])
  assert.ok(banks.every(b => b.country === 'ZM' || b.country === 'ZA'))
  assert.equal(new Set(banks.map(b => b.code)).size, banks.length, 'bank codes are unique')
  for (const name of ['Zanaco', 'Absa Bank Zambia', 'Standard Chartered Zambia', 'Stanbic Bank Zambia', 'FNB Zambia', 'Indo Zambia Bank']) assert.ok(banksIn('ZM').some(b => b.name === name), name)
  for (const name of ['Standard Bank', 'Absa', 'FNB', 'Nedbank', 'Capitec', 'African Bank', 'TymeBank', 'Investec']) assert.ok(banksIn('ZA').some(b => b.name === name), name)
})

test('a bank from the other country is refused, not moved', () => {
  const r = checkBankDetails({ country: 'ZA', bankCode: 'zm-zanaco', accountNumber: '1234567890' })
  assert.equal(r.ok, false)
  assert.match(r.errors.bankCode, /not a bank in South Africa/)
})

test('account numbers follow each bank\'s length rule, digits only', () => {
  assert.equal(checkBankDetails({ country: 'ZA', bankCode: 'za-nedbank', accountNumber: '12345678901' }).ok, false)
  assert.equal(checkBankDetails({ country: 'ZA', bankCode: 'za-nedbank', accountNumber: '1234567890' }).ok, true)
  assert.equal(checkBankDetails({ country: 'ZM', bankCode: 'zm-zanaco', accountNumber: '1234567' }).ok, false)
  assert.equal(checkBankDetails({ country: 'ZM', bankCode: 'zm-zanaco', accountNumber: '1234-5678-9012' }).ok, true)
  assert.equal(checkBankDetails({ country: 'ZM', bankCode: 'zm-zanaco', accountNumber: '12345678901234567' }).ok, false)
})

test('Cash Send codes are 10 random digits; older 8-digit codes are still recognised', () => {
  const codes = new Set(Array.from({ length: 2000 }, () => newCashCode()))
  assert.ok([...codes].every(c => /^\d{10}$/.test(c)))
  assert.ok(codes.size > 1990, 'codes do not repeat in practice')
  assert.ok(isCashCodeFormat('0123456789') && isCashCodeFormat('01234567'))
  assert.ok(!isCashCodeFormat('123456789') && !isCashCodeFormat('12345678901') && !isCashCodeFormat('12345abcde'))
})

test('withdrawal PINs are 4 digits and not obvious', () => {
  for (const pin of ['0000', '7777', '1234', '2345', '4321', '9876', '1212', '123', '12345', 'abcd', 1234]) assert.ok(withdrawalPinProblem(pin), String(pin))
  for (const pin of ['4826', '7391', '0590']) assert.equal(withdrawalPinProblem(pin), null, pin)
})

test('the Cash Send expiry is configurable within 1 to 168 hours', () => {
  const before = process.env.CASH_SEND_EXPIRY_HOURS
  try {
    delete process.env.CASH_SEND_EXPIRY_HOURS; assert.equal(cashSendHours(), 24)
    process.env.CASH_SEND_EXPIRY_HOURS = '6'; assert.equal(cashSendHours(), 6)
    process.env.CASH_SEND_EXPIRY_HOURS = '500'; assert.equal(cashSendHours(), 24)
    process.env.CASH_SEND_EXPIRY_HOURS = 'x'; assert.equal(cashSendHours(), 24)
  } finally { if (before === undefined) delete process.env.CASH_SEND_EXPIRY_HOURS; else process.env.CASH_SEND_EXPIRY_HOURS = before }
})

test('saved home shortcuts keep working: renamed labels move, unknown ones are dropped before the limit', async () => {
  const { migrateFavourites } = await import('../src/components/mobile/shortcuts.ts')
  assert.deepEqual(migrateFavourites(['Transact', 'Scan to pay', 'Spending', 'Airtime and power', 'Cards']), ['Transfers', 'Accounts', 'Payments', 'Cards'])
  assert.deepEqual(migrateFavourites(['Gone', 'Old', 'Missing', 'Nope', 'Cash code']), ['Cash Send'])
  assert.deepEqual(migrateFavourites('not a list'), [])
})

test('app amounts: kept as typed, refused when malformed, limits only as errors', async () => {
  const { amountProblem, parseKwacha, formatMoney } = await import('../src/lib/money.ts')
  assert.equal(parseKwacha('1,250.50'), 125_050)
  for (const bad of ['-10', '10.999', '1.2.3', '10k', '', '1,50']) assert.equal(amountProblem(bad, 100), 'Invalid amount', bad)
  assert.equal(amountProblem('5', 1_000), `Minimum ${formatMoney(1_000)}`)
  assert.equal(amountProblem('6000', 1_000, 500_000), `Maximum ${formatMoney(500_000)}`)
  assert.equal(amountProblem('1,000.00', 1_000, 500_000), undefined)
})

test('business directors: names, ID numbers and phones are checked; duplicates refused', async () => {
  const { checkDirectors, MAX_OTHER_DIRECTORS } = await import('../src/lib/directors.ts')
  assert.deepEqual(checkDirectors(undefined), { directors: [], errors: {} })
  const ok = checkDirectors([{ fullName: ' Mary  Banda ', idNumber: '123456/78/1', phone: '+260 97 123 4567' }])
  assert.deepEqual(ok.errors, {}); assert.deepEqual(ok.directors[0], { fullName: 'Mary Banda', idNumber: '123456/78/1', phone: '+260971234567' })
  const bad = checkDirectors([{ fullName: 'Mary', idNumber: '12', phone: 'abc' }, { fullName: 'John Phiri', idNumber: 'ZN123456' }, { fullName: 'Jane Phiri', idNumber: 'zn123456' }])
  assert.equal(bad.errors['directors.0.fullName'], 'Enter first and last name'); assert.equal(bad.errors['directors.0.idNumber'], 'Invalid NRC or passport number'); assert.equal(bad.errors['directors.0.phone'], 'Invalid phone number')
  assert.equal(bad.errors['directors.2.idNumber'], 'Already listed')
  assert.ok(checkDirectors(Array.from({ length: MAX_OTHER_DIRECTORS + 1 }, () => ({}))).errors.directors)
  assert.ok(checkDirectors('x').errors.directors)
})

test('directors: NRC with or without slashes is one person; accented names are accepted', async () => {
  const { checkDirectors } = await import('../src/lib/directors.ts')
  const dup = checkDirectors([{ fullName: 'Mary Banda', idNumber: '123456/78/1' }, { fullName: 'Mary Banda', idNumber: '123456781' }])
  assert.equal(dup.errors['directors.1.idNumber'], 'Already listed')
  const accented = checkDirectors([{ fullName: 'Chipo Mwánza', idNumber: 'ZN1234567' }, { fullName: 'René Ng’andu'.replace('’', "'"), idNumber: 'ZN7654321' }])
  assert.deepEqual(accented.errors, {})
})

test('support requests: a signed-in customer’s stored name of any length is accepted', async () => {
  const { validateSupport } = await import('../src/lib/support-validation.ts')
  const base = { email: 'a@b.co', topic: 'Insurance enquiry', message: 'Please call me back.', consent: true }
  assert.ok(validateSupport({ ...base, name: 'A' }).name, 'a typed one-letter name is still refused')
  assert.equal(validateSupport({ ...base, name: 'A' }, { accountName: true }).name, undefined)
})

test('form drafts kept across sign-in go back only to the customer who wrote them, once', async () => {
  const store = new Map()
  globalThis.window = { sessionStorage: { setItem: (k, v) => store.set(k, v), getItem: k => store.get(k) ?? null, removeItem: k => store.delete(k) } }
  const { saveDraft, takeDraft } = await import('../src/components/manshya/draft.ts')
  assert.equal(saveDraft('support', 7, { message: 'Please call me' }), true)
  assert.equal(takeDraft('support', 8), null, 'another customer never sees it')
  assert.equal(takeDraft('support', 7), null, 'and it was discarded, not kept for later')
  saveDraft('support', 7, { message: 'Please call me' })
  assert.deepEqual(takeDraft('support', '7'), { message: 'Please call me' })
  assert.equal(takeDraft('support', 7), null, 'restored once')
  globalThis.window = { sessionStorage: { setItem: () => { throw new Error('full') }, getItem: () => null, removeItem: () => {} } }
  assert.equal(saveDraft('support', 7, { message: 'x' }), false, 'a draft that cannot be saved is reported')
  delete globalThis.window
})

test('signed-in forms are sent only by the customer who opened them', async () => {
  const { signedInFormProblem } = await import('../src/lib/support-validation.ts')
  assert.equal(signedInFormProblem(null, { name: 'x' }), null, 'website forms are unaffected')
  assert.equal(signedInFormProblem(null, { signedIn: true }).status, 401, 'session ended')
  assert.equal(signedInFormProblem({ id: 8 }, { signedIn: true, customerId: 7 }).status, 409, 'another customer now signed in')
  assert.equal(signedInFormProblem({ id: 8 }, { signedIn: true, customerId: 7 }).signal, 'wrongCustomer', 'a distinct signal, not session ended')
  assert.equal(signedInFormProblem(null, { signedIn: true }).signal, 'sessionEnded')
  assert.equal(signedInFormProblem({ id: 7 }, { signedIn: true, customerId: '7' }), null)
  assert.equal(signedInFormProblem({ id: 7 }, { signedIn: true }).signal, 'reload', 'an older form without the customer id must reload')
})
