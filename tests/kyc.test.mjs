import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const kyc = await import('../src/lib/kyc.ts')
const { validateApplication } = await import('../src/lib/application-validation.ts')

test('identity numbers: SA ID (date, citizenship, Luhn), Zambian NRC, passport', () => {
  assert.equal(kyc.saIdProblem('8001015009087'), null)
  assert.equal(kyc.saIdProblem('8001015009087', '1980-01-01'), null)
  assert.match(kyc.saIdProblem('8001015009088'), /does not look right/)          // check digit
  assert.match(kyc.saIdProblem('8001015009087', '1980-02-01'), /date of birth/)
  assert.match(kyc.saIdProblem('8013015009087'), /valid date/)                    // month 13
  assert.match(kyc.saIdProblem('8001015009287'), /Check the ID number/)           // citizenship digit 2
  assert.match(kyc.saIdProblem('80010150090'), /13 digits/)
  assert.equal(kyc.idNumberProblem('NRC', '123456/78/9'), null)
  assert.match(kyc.idNumberProblem('NRC', '12345678'), /123456\/78\/9/)
  assert.equal(kyc.idNumberProblem('Passport', 'ZN123456'), null)
  assert.match(kyc.idNumberProblem('Passport', 'AB-1'), /6 to 9/)
  assert.match(kyc.idNumberProblem('Driving licence', 'x'), /Choose/)
})

test('application rules follow the country: phone, provinces, identity documents, PEP source of wealth', () => {
  assert.deepEqual(validateApplication({ jurisdiction: 'ZA', phone: '+27821234567', province: 'Gauteng', idType: 'SA ID', idNumber: '8001015009087', birthDate: '1980-01-01' }), {})
  assert.ok(validateApplication({ jurisdiction: 'ZA', phone: '+260971234567' }).phone)
  assert.ok(validateApplication({ jurisdiction: 'ZA', province: 'Lusaka' }).province)
  assert.ok(validateApplication({ jurisdiction: 'ZA', idType: 'NRC', idNumber: '123456/78/9' }).idType)
  assert.deepEqual(validateApplication({ phone: '+260971234567', province: 'Lusaka', idType: 'NRC', idNumber: '123456/78/9' }), {}, 'Zambia stays the default')
  assert.ok(validateApplication({ jurisdiction: 'XX' }).jurisdiction)
  assert.ok(validateApplication({ politicallyExposed: true, sourceOfWealth: '' }, true).sourceOfWealth)
  assert.equal(validateApplication({ politicallyExposed: false }, true).sourceOfWealth, undefined)
})

test('documents and risk rating: business documents; PEP always high; points otherwise', () => {
  assert.deepEqual(kyc.requiredDocuments('Everyday'), ['identity', 'address', 'selfie'])
  assert.deepEqual(kyc.requiredDocuments('Business'), ['identity', 'address', 'selfie', 'business-registration', 'ownership'])
  assert.equal(kyc.riskProfile({ jurisdiction: 'ZM', nationality: 'Zambian', accountType: 'Everyday', sourceOfFunds: 'Salary', monthlyIncome: 5_000, employment: 'Employed' }).rating, 'low')
  assert.equal(kyc.riskProfile({ jurisdiction: 'ZM', nationality: 'Zambian', politicallyExposed: true }).rating, 'high')
  const foreignBiz = kyc.riskProfile({ jurisdiction: 'ZA', nationality: 'Zimbabwean', accountType: 'Business' })
  assert.equal(foreignBiz.score, 3); assert.equal(foreignBiz.rating, 'medium')
  const many = kyc.riskProfile({ jurisdiction: 'ZA', nationality: 'Zimbabwean', accountType: 'Business', sourceOfFunds: 'Other', monthlyIncome: 100_000, employment: 'Student' })
  assert.equal(many.score, 6); assert.equal(many.rating, 'high'); assert.equal(many.factors.length, 4)
  assert.equal(kyc.riskProfile({ jurisdiction: 'ZA', nationality: 'South African' }).score, 0)
})

test('beneficial owners, review dates and proof of address age', () => {
  const ok = { fullName: 'Grace Phiri', nationality: 'Zambian', idType: 'NRC', idNumber: '654321/87/2', ownershipPercent: 40, control: 'shareholder' }
  assert.deepEqual(kyc.ownersProblems([ok], true), {})
  assert.ok(kyc.ownersProblems([], true).beneficialOwners)
  assert.ok(kyc.ownersProblems(undefined, true).beneficialOwners)
  assert.deepEqual(kyc.ownersProblems(undefined, false), {})
  assert.match(kyc.ownersProblems([ok, { ...ok, ownershipPercent: 61 }], true).beneficialOwners, /more than 100/)
  assert.ok(kyc.ownersProblems([{ ...ok, idNumber: '1' }], true)['beneficialOwners.0.idNumber'])
  assert.ok(kyc.ownersProblems([{ ...ok, ownershipPercent: 120 }], false)['beneficialOwners.0.ownershipPercent'])
  assert.ok(kyc.ownersProblems([{ ...ok, control: 'boss' }], false)['beneficialOwners.0.control'])
  assert.ok(kyc.ownersProblems(Array(11).fill(ok), false).beneficialOwners)
  assert.equal(kyc.riskProfile({ jurisdiction: 'ZM', nationality: 'Zambian', accountType: 'Business', beneficialOwners: [{ ...ok, politicallyExposed: true }] }).rating, 'high')
  // Review dates: 12 / 24 / 36 months by rating; end of month clamps.
  assert.equal(kyc.nextReviewDue('high', new Date('2026-12-18T10:00:00Z'), {}), '2027-12-18')
  assert.equal(kyc.nextReviewDue('medium', new Date('2026-12-18T10:00:00Z'), {}), '2028-12-18')
  assert.equal(kyc.nextReviewDue(undefined, new Date('2026-12-18T10:00:00Z'), {}), '2029-12-18')
  assert.equal(kyc.nextReviewDue('high', new Date('2027-02-28T10:00:00Z'), {}), '2028-02-28')
  assert.equal(kyc.nextReviewDue('high', new Date('2028-02-29T10:00:00Z'), {}), '2029-02-28')
  assert.equal(kyc.nextReviewDue('high', new Date('2026-12-18T10:00:00Z'), { KYC_REVIEW_MONTHS_HIGH: '6' }), '2027-06-18')
  // Proof of address: within 92 days (configurable), not in the future, date required.
  const on = new Date('2026-12-18T10:00:00Z')
  assert.equal(kyc.addressProofProblem('2026-09-17', on, {}), null)
  assert.match(kyc.addressProofProblem('2026-09-16', on, {}), /older than 92 days/)
  assert.match(kyc.addressProofProblem('2026-12-19', on, {}), /future/)
  assert.match(kyc.addressProofProblem(null, on, {}), /Record the date/)
  assert.equal(kyc.addressProofProblem('2026-08-01', on, { PROOF_OF_ADDRESS_DAYS: '180' }), null)
})
