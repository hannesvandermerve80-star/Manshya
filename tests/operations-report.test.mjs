import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const r = await import('../src/lib/operations-report.ts')
const at = (d, h = 10) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`
const input = {
  users: [{ createdAt: at(1), jurisdiction: 'ZM' }, { createdAt: at(2), jurisdiction: 'ZA' }, { createdAt: at(2) }],
  accounts: [
    { id: 1, status: 'active', currency: 'ZMW', balance: 100_000, createdAt: at(1) },
    { id: 2, status: 'active', currency: 'ZAR', balance: 50_000, createdAt: at(2) },
    { id: 3, status: 'closed', currency: 'ZMW', balance: 999, createdAt: at(2) },
    { id: 4, status: 'frozen', currency: 'ZMW', balance: 1_000, createdAt: at(3) },
  ],
  transactions: [
    { type: 'deposit', direction: 'credit', amount: 20_000, createdAt: at(1), account: 1 },
    { type: 'deposit', direction: 'credit', amount: 7_000, createdAt: at(2, 23), account: { id: 2 } },
    { type: 'withdrawal', direction: 'debit', amount: 5_000, createdAt: at(2), account: 1 },
    { type: 'loan-repayment', direction: 'debit', amount: 3_000, createdAt: at(3), account: 1 },
    { type: 'transfer-out', direction: 'debit', amount: 1_000, createdAt: at(3), account: 1 },
  ],
  loans: [{ status: 'disbursed', amount: 500_000, outstanding: 450_000, disbursedAt: at(1), createdAt: at(1) }, { status: 'declined', amount: 10_000, createdAt: at(2) }],
  riskFlags: [{ status: 'open', score: 80, createdAt: at(1) }, { status: 'cleared', score: 40, createdAt: at(2) }],
  failures: [{ kind: 'card-declined', createdAt: at(1) }, { kind: 'card-declined', createdAt: at(2) }, { kind: 'bill-failed', createdAt: at(2) }],
  gateway: [{ status: 'posted', amount: 10_000, createdAt: at(1) }, { status: 'unmatched', amount: 2_000, createdAt: at(1) }],
  journals: [
    { currency: 'ZMW', createdAt: at(1), lines: [{ code: '2010', debit: 1_500 }, { code: '4100', credit: 1_500 }] },
    { currency: 'ZMW', createdAt: at(2), lines: [{ code: '4100', debit: 500 }, { code: '2010', credit: 500 }] },
    { currency: 'ZAR', createdAt: at(2), lines: [{ code: '2010', debit: 300 }, { code: '4300', credit: 300 }] },
    { currency: 'ZMW', createdAt: at(3), lines: [{ code: '5100', debit: 200 }, { code: '2020', credit: 200 }] },
    { currency: 'USD', createdAt: at(3), lines: [{ code: '1970', debit: 1 }, { code: '1020', credit: 1 }] },
  ],
  glBalances: { ZMW: { 1030: 70_000, 2400: 4_000 }, ZAR: { 1030: 1_000 } },
}

test('operations summary: customers, accounts, balances (closed excluded), money in and out per currency', () => {
  const s = r.operationsSummary(input)
  assert.deepEqual(s.registrations, { total: 3, ZM: 2, ZA: 1 })
  assert.deepEqual(s.accounts.active, { ZMW: 1, ZAR: 1 })
  assert.deepEqual(s.accounts.byStatus, { active: 2, closed: 1, frozen: 1 })
  assert.deepEqual(s.balances, { ZMW: 101_000, ZAR: 50_000 })
  assert.deepEqual(s.deposits, { ZMW: 20_000, ZAR: 7_000 })
  assert.deepEqual(s.withdrawals, { ZMW: 5_000 })
  assert.deepEqual(s.repayments, { ZMW: 3_000 })
  assert.equal(s.transactions, 5)
  assert.deepEqual(s.volume, { '2026-12-01': 1, '2026-12-03': 3, '2026-12-02': 1 }, 'a deposit at 23:00 UTC is the next Lusaka day')
})

test('loans, risk, failures, settlements and revenue', () => {
  const s = r.operationsSummary(input)
  assert.deepEqual([s.loans.applied, s.loans.disbursed, s.loans.disbursedAmount, s.loans.outstanding], [2, 1, 500_000, 450_000])
  assert.deepEqual(s.suspicious, { flagged: 2, open: 1, escalated: 0, highScore: 1 })
  assert.deepEqual(s.failed, { 'card-declined': 2, 'bill-failed': 1 })
  assert.deepEqual(s.settlements.byStatus.unmatched, { count: 1, amount: 2_000 })
  const zm = s.pl.find(p => p.currency === 'ZMW'), za = s.pl.find(p => p.currency === 'ZAR')
  assert.deepEqual([zm.revenue, zm.expenses, zm.net], [1_000, 200, 800], 'fee refund debits reduce revenue')
  assert.deepEqual([za.revenue, za.revenueBy], [300, { 4300: 300 }])
  assert.deepEqual(s.settlementPositions.find(p => p.currency === 'ZMW'), { currency: 'ZMW', bank: 70_000, mobileMoney: 0, cardScheme: 4_000, suspense: 0 })
})

test('export table carries every section, amounts in major units', () => {
  const t = r.operationsTable(r.operationsSummary(input), '2026-12-01', '2026-12-03')
  assert.deepEqual(t.headers, ['Section', 'Item', 'ZMW (or count)', 'ZAR', 'Note'])
  const row = item => t.rows.find(x => x[1] === item)
  assert.deepEqual(row('Deposits').slice(2, 4), [200, 70])
  assert.deepEqual(row('Net').slice(2, 4), [8, 3])
  assert.ok(row('Card payments declined'))
  assert.ok(!t.rows.some(x => String(x[4]).includes('@')), 'no customer details')
})
