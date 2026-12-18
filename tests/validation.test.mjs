import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'
const { emptyApplication, validateApplication } = await import('../src/lib/application-validation.ts')
const { validateSupport } = await import('../src/lib/support-validation.ts')

const valid = {
  ...emptyApplication,
  fullName: 'Fictional Test Applicant',
  phone: '+260970000000',
  birthDate: '1990-01-15',
  nationality: 'Zambian',
  idNumber: '000000/00/0',
  address: 'Fictional address for automated testing',
  city: 'Lusaka',
  termsAccepted: true,
  privacyAccepted: true,
}

test('complete application accepts valid fictional Zambian details', () => {
  assert.deepEqual(validateApplication(valid, true), {})
})
test('drafts permit unfinished details', () => {
  assert.deepEqual(validateApplication(emptyApplication), {})
})
test('application requires all consent before submission', () => {
  const errors = validateApplication({ ...valid, termsAccepted: false, privacyAccepted: false }, true)
  assert.ok(errors.termsAccepted)
  assert.ok(errors.privacyAccepted)
})
test('underage applicants are rejected', () => {
  assert.ok(validateApplication({ ...valid, birthDate: new Date().toISOString().slice(0, 10) }, true).birthDate)
})
test('invalid calendar dates cannot be normalised into valid dates', () => {
  assert.ok(validateApplication({ ...valid, birthDate: '1995-02-31' }, true).birthDate)
})
test('phone numbers require the Zambian country code and correct length', () => {
  assert.ok(validateApplication({ ...valid, phone: '+15550100200' }, true).phone)
  assert.deepEqual(validateApplication({ ...valid, phone: '+260 970 000 000' }, true), {})
})
test('NRC, account type, and province values are validated', () => {
  const errors = validateApplication({ ...valid, idNumber: 'invalid', accountType: 'admin', province: 'invalid' }, true)
  assert.ok(errors.idNumber)
  assert.ok(errors.accountType)
  assert.ok(errors.province)
})
test('income rejects negative, non-finite, and non-numeric values', () => {
  for (const monthlyIncome of [-1, Infinity, NaN, '1000']) {
    assert.ok(validateApplication({ ...valid, monthlyIncome }, true).monthlyIncome)
  }
})
test('support requests accept a valid consented enquiry', () => {
  assert.deepEqual(validateSupport({ name: 'Test Applicant', email: 'test@example.com', topic: 'Application help', message: 'Fictional test enquiry about the application process.', consent: true }), {})
})
test('support requests reject invalid input and missing consent', () => {
  const errors = validateSupport({ name: '', email: 'invalid', topic: 'unknown', message: 'short', consent: false })
  assert.deepEqual(Object.keys(errors).sort(), ['consent', 'email', 'message', 'name', 'topic'])
})
test('support messages cannot exceed the maximum length', () => {
  assert.ok(validateSupport({ name: 'Test Applicant', email: 'test@example.com', topic: 'Complaint', message: 'x'.repeat(3001), consent: true }).message)
})
test('null values from stored drafts count as not provided, not as invalid', () => {
  const stored = { ...emptyApplication, fullName: 'A Person', phone: null, birthDate: null, idNumber: null, monthlyIncome: null }
  assert.deepEqual(validateApplication(stored), {})
  const errors = validateApplication(stored, true)
  assert.ok(errors.phone && errors.birthDate && errors.idNumber)
})
