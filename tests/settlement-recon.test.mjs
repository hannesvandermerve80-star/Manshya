import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const r = await import('../src/lib/settlement-recon.ts')

test('signed amounts in major units', () => {
  assert.equal(r.signedMinor('1,250.50'), 125050)
  assert.equal(r.signedMinor('-3'), -300)
  assert.equal(r.signedMinor('(10.05)'), -1005)
  assert.equal(r.signedMinor('+7.5'), 750)
  for (const bad of ['', 'abc', '1.234', '--1', '1e5', null]) assert.equal(r.signedMinor(bad), null)
})

test('statement CSV: header in any order, signed amount or credit/debit, quotes', () => {
  const a = r.parseStatementCsv('Reference,Date,Amount,Description\nEFT-123456,2026-12-01,"1,000.00","Payer, Ltd"\nCHG-1,2026-12-02,-12.50,Bank charge\n')
  assert.deepEqual(a.lines, [
    { line: 1, date: '2026-12-01', reference: 'EFT-123456', description: 'Payer, Ltd', amount: 100000 },
    { line: 2, date: '2026-12-02', reference: 'CHG-1', description: 'Bank charge', amount: -1250 },
  ])
  const b = r.parseStatementCsv('date,reference,credit,debit\n2026-12-01,A1,50.00,\n2026-12-01,A2,,20.00')
  assert.deepEqual(b.lines.map(l => l.amount), [5000, -2000])
  assert.match(r.parseStatementCsv('when,ref,amt\n').error, /header/)
  assert.match(r.parseStatementCsv('date,reference,amount\n2026-13-01,X,1').error, /Line 1: the date/)
  assert.match(r.parseStatementCsv('date,reference,amount\n2026-12-01,X,0').error, /non-zero/)
  assert.match(r.parseStatementCsv('date,reference,credit,debit\n2026-12-01,X,5,5').error, /Line 1/)
})

test('a statement must add up and stay inside its period', () => {
  const lines = [{ line: 1, date: '2026-12-03', reference: 'A', description: '', amount: 500 }]
  const ok = { periodFrom: '2026-12-01', periodTo: '2026-12-31', opening: 1000, closing: 1500, lines }
  assert.equal(r.statementProblem(ok, '2027-01-02'), null)
  assert.match(r.statementProblem({ ...ok, closing: 1499 }, '2027-01-02'), /does not add up/)
  assert.match(r.statementProblem(ok, '2026-12-30'), /future/)
  assert.match(r.statementProblem({ ...ok, periodFrom: '2026-12-04' }, '2027-01-02'), /outside/)
  assert.match(r.statementProblem({ ...ok, periodFrom: '2026-08-01' }, '2027-01-02'), /92 days/)
})

const L = (line, amount, reference, date = '2026-12-05', description = '') => ({ line, date, reference, description, amount })
const I = (id, amount, keys, date = '2026-12-05', narrative = '') => ({ journalId: String(id), journalReference: `JE-${id}`, date, amount, narrative, keys: [`JE-${id}`, ...keys] })

test('matching: reference first, then batch, then amount and date; nothing used twice', () => {
  const lines = [L(1, 10000, 'eft:PROV123456'), L(2, 4500, 'CARDSET-1205'), L(3, 700, 'X', '2026-12-06'), L(4, 999, 'Q'), L(5, -250, 'charges')]
  const items = [
    I(1, 10000, ['DEP-PROV123456', 'eft:PROV123456']),
    I(2, 2000, ['CARDSET-1205']), I(3, 2500, ['CARDSET-1205']),
    I(4, 700, ['PAY-ZZ']),
    I(5, 999, ['A']), I(6, 999, ['B']),
    I(7, 3300, ['WDR-OPEN']),
  ]
  const m = r.matchStatement(lines, items)
  assert.deepEqual(m.matches.map(x => [x.rule, x.lines, x.journals]), [
    ['reference', [1], ['JE-1']],
    ['reference', [2], ['JE-2', 'JE-3']],
    ['amount-date', [3], ['JE-4']],
  ])
  assert.deepEqual(m.unmatchedLines.map(l => l.line), [4, 5]) // line 4 has two candidates: left for a person
  assert.deepEqual(m.unmatchedItems.map(i => i.journalReference), ['JE-5', 'JE-6', 'JE-7'])
})

test('a reference found in the description, or in the narrative, also matches', () => {
  const m = r.matchStatement([L(1, 300, 'BANKREF9', '2026-12-05', 'payout WDR-AB12CD to client')], [I(9, 300, ['WDR-AB12CD'])])
  assert.equal(m.matches[0].rule, 'reference')
  const n = r.matchStatement([L(1, 300, 'TICKET-778899')], [I(9, 300, [], '2026-12-20', 'Deal ticket-778899 settled')])
  assert.equal(n.matches[0].rule, 'reference')
})

test('amount and date respects the tolerance', () => {
  const m = r.matchStatement([L(1, 500, 'X', '2026-12-10')], [I(1, 500, [], '2026-12-05')])
  assert.equal(m.matches.length, 0)
})

test('manual matches are checked', () => {
  const lines = [L(1, 1000, 'A'), L(2, 500, 'B'), L(3, 500, 'C')]
  const items = [I(1, 2000, []), I(2, 300, [])]
  const m = r.matchStatement(lines, items, [{ lines: [1, 2, 3], journals: ['JE-1'] }])
  assert.deepEqual(m.matches[0], { lines: [1, 2, 3], journals: ['JE-1'], rule: 'manual', amount: 2000 })
  assert.match(r.matchStatement(lines, items, [{ lines: [1], journals: ['JE-1'] }]).error, /total 10.00 but the journals total 20.00/)
  assert.match(r.matchStatement(lines, items, [{ lines: [9], journals: ['JE-1'] }]).error, /no line L9/)
  assert.match(r.matchStatement(lines, items, [{ lines: [1], journals: ['JE-77'] }]).error, /JE-77 is not an unreconciled/)
  assert.match(r.matchStatement(lines, items, [{ lines: [2], journals: ['JE-2'] }, { lines: [2], journals: ['JE-2'] }]).error, /total|already/)
  assert.deepEqual(r.parseManualMatches('1, 2 = JE-1, JE-2\nC3 = JE-9').manual, [{ lines: [1, 2], journals: ['JE-1', 'JE-2'] }, { lines: [r.CARRIED_BASE + 3], journals: ['JE-9'] }])
  assert.match(r.parseManualMatches('JE-1').error, /line numbers = journal references/)
})

test('summary: the difference is explained by what is in transit and what is not in the ledger', () => {
  // Statement closes at 10 000; ledger at 10 300: +500 recorded but not yet on the statement, -200 charge not yet booked.
  const m = { matches: [], unmatchedLines: [L(4, -200, 'CHG')], unmatchedItems: [I(7, 500, [])] }
  const s = r.summarise(m, 1_000_000, 1_000_300 + 0, { L4: 'bank charges, to be booked' })
  assert.equal(s.difference, 300)
  assert.equal(s.inTransit, 500)
  assert.equal(s.notInLedger, -200)
  assert.equal(s.unexplainedDifference, 300 - (500 + 200))
  assert.deepEqual(s.unexplainedItems, ['JE-7'])
  const balanced = r.summarise(m, 1_000_000, 1_000_700)
  assert.equal(balanced.unexplainedDifference, 0)
  assert.deepEqual(r.parseExplanations('L4: bank charges\nJE-7: on the next statement\nC2: carried charge').explanations, { L4: 'bank charges', 'JE-7': 'on the next statement', C2: 'carried charge' })
  assert.match(r.parseExplanations('L4: no').error, /5 to 200/)
})

test('natural side: assets up with debits, the card scheme payable up with credits', () => {
  assert.equal(r.naturalAmount('1030', { debit: 500, credit: 0 }), 500)
  assert.equal(r.naturalAmount('1040', { debit: 0, credit: 200 }), -200)
  assert.equal(r.naturalAmount('2400', { debit: 0, credit: 900 }), 900)
  assert.equal(r.lineLabel(3), 'L3')
  assert.equal(r.lineLabel(r.CARRIED_BASE + 2), 'C2')
  assert.equal(r.lusakaDay('2026-12-19T22:30:00Z'), '2026-12-20')
  assert.equal(r.endOfLusakaDay('2026-12-20').toISOString(), '2026-12-20T21:59:59.999Z')
})
