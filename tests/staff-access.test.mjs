import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const { PAGE_ACCESS, mayOpen, rolesFor } = await import('../src/lib/staff-access.ts')
const { STAFF_ROLES, BANK_ADMIN_MANAGES } = await import('../src/collections/banking-access.ts')

test('a super admin opens every page; nobody without a role opens any', () => {
  for (const page of Object.keys(PAGE_ACCESS)) {
    assert.equal(mayOpen(page, 'super-admin'), true)
    assert.equal(mayOpen(page, null), false)
    assert.equal(rolesFor(page)[0], 'super-admin')
  }
})

test('every role named on a page is a real staff role', () => {
  for (const [page, roles] of Object.entries(PAGE_ACCESS)) for (const r of roles) assert.ok(STAFF_ROLES.includes(r), `${page}: ${r}`)
})

test('the full transaction export is only for roles that read customer money records', () => {
  for (const r of ['hr', 'support', 'treasury', 'system-operator', 'bank-admin']) assert.equal(mayOpen('transactionsExport', r), false, r)
  for (const r of ['operations', 'compliance', 'risk', 'teller', 'branch-admin', 'finance', 'audit']) assert.equal(mayOpen('transactionsExport', r), true, r)
})

test('new roles: what each opens', () => {
  assert.deepEqual(Object.keys(PAGE_ACCESS).filter(p => mayOpen(p, 'bank-admin')), ['reports', 'ledger', 'financialStatements', 'operations', 'treasury', 'settlement', 'incidents', 'atm', 'atmGlobal', 'readiness'])
  assert.deepEqual(Object.keys(PAGE_ACCESS).filter(p => mayOpen(p, 'branch-admin')), ['teller', 'reports', 'transactionsExport'])
  assert.deepEqual(Object.keys(PAGE_ACCESS).filter(p => mayOpen(p, 'risk')), ['reports', 'transactionsExport', 'ledger', 'financialStatements', 'operations', 'treasury', 'settlement', 'incidents', 'atmGlobal'])
  assert.deepEqual(Object.keys(PAGE_ACCESS).filter(p => mayOpen(p, 'system-operator')), ['incidents', 'atm', 'atmGlobal', 'gateway', 'readiness'])
  assert.deepEqual(Object.keys(PAGE_ACCESS).filter(p => mayOpen(p, 'hr')), [])
})

test('a bank admin manages every role except super admin and bank admin', () => {
  assert.deepEqual([...BANK_ADMIN_MANAGES].sort(), STAFF_ROLES.filter(r => r !== 'super-admin' && r !== 'bank-admin').sort())
})
