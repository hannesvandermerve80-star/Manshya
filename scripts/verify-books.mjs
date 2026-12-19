#!/usr/bin/env node
/**
 * Independent check of Manshya's books, straight from the database file with SQL. It uses none of the application's
 * code (no Payload, no src/lib), so it does not share the ledger's assumptions: it is an outside auditor of the data.
 * Read-only. Run it against production's database file, a backup or a restored copy.
 *
 *   node scripts/verify-books.mjs /path/to/manshya.db          (or DATABASE_URL=file:/path/to/manshya.db)
 *   node scripts/verify-books.mjs /path/to/manshya.db --json   (machine-readable report)
 *
 * Exit code 0: every check passed. 1: a check failed (the report says which and by how much). 2: could not run.
 *
 * Checks:
 *  1. every journal has at least two lines, each line is a debit or a credit (not both, never negative), and the
 *     journal balances;
 *  2. every line uses an account in the chart of accounts;
 *  3. per currency, total debits equal total credits (the trial balance balances);
 *  4. every customer account: its balance equals its posted transactions (credits minus debits), each transaction's
 *     "balance after" follows from the one before, and no balance is negative;
 *  5. every customer account: its balance equals its own lines on its deposit ledger account (the sub-ledger);
 *  6. per currency and product, customer balances equal the deposit ledger accounts (2010 Everyday, 2020 Savings,
 *     2030 Business);
 *  7. the internal transfer clearing account (1950) nets to zero in every currency;
 *  8. per currency, the notes in ATM cassettes equal cash in ATMs (1020);
 *  9. the cash expected in open teller drawers equals cash in teller drawers (1011);
 * 10. what customers owe on loans paid out equals loans receivable (1200);
 * 11. no account's active holds exceed its balance (available balance is never negative).
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'

const args = process.argv.slice(2)
const json = args.includes('--json')
const fileArg = args.find(a => !a.startsWith('--')) ?? (process.env.DATABASE_URL ?? '').replace(/^file:/, '')
if (!fileArg || !existsSync(fileArg)) {
  console.error('Usage: node scripts/verify-books.mjs <database file> [--json]  (or set DATABASE_URL=file:...)')
  process.exit(2)
}

const db = new DatabaseSync(fileArg, { readOnly: true })
const all = (sql, ...p) => db.prepare(sql).all(...p)
const one = (sql, ...p) => db.prepare(sql).get(...p)
const tableExists = name => !!one(`SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?`, name)
const DEPOSIT = { Everyday: '2010', Savings: '2020', Business: '2030' }
const checks = []
const record = (name, problems, detail) => checks.push({ name, ok: problems.length === 0, problems: problems.slice(0, 50), problemCount: problems.length, ...(detail ? { detail } : {}) })
const num = v => Number(v ?? 0)

// Balances per (code, currency), natural sign added later.
const lineTotals = all(`SELECT l.code AS code, j.currency AS currency, SUM(COALESCE(l.debit, 0)) AS dr, SUM(COALESCE(l.credit, 0)) AS cr
  FROM journal_entries_lines l JOIN journal_entries j ON j.id = l._parent_id GROUP BY l.code, j.currency`)
const gl = (code, currency, side) => {
  const r = lineTotals.find(x => x.code === code && x.currency === currency)
  if (!r) return 0
  return side === 'debit' ? num(r.dr) - num(r.cr) : num(r.cr) - num(r.dr)
}
const currencies = [...new Set([...lineTotals.map(r => r.currency), ...all(`SELECT DISTINCT COALESCE(currency, 'ZMW') AS c FROM accounts`).map(r => r.c)])].sort()

// 1. Journals.
{
  const problems = []
  const bad = all(`SELECT j.reference AS ref, COUNT(l.id) AS n, SUM(COALESCE(l.debit, 0)) AS dr, SUM(COALESCE(l.credit, 0)) AS cr,
      SUM(CASE WHEN COALESCE(l.debit, 0) < 0 OR COALESCE(l.credit, 0) < 0 THEN 1 ELSE 0 END) AS neg,
      SUM(CASE WHEN COALESCE(l.debit, 0) > 0 AND COALESCE(l.credit, 0) > 0 THEN 1 ELSE 0 END) AS both,
      SUM(CASE WHEN COALESCE(l.debit, 0) = 0 AND COALESCE(l.credit, 0) = 0 THEN 1 ELSE 0 END) AS empty
    FROM journal_entries j LEFT JOIN journal_entries_lines l ON l._parent_id = j.id GROUP BY j.id
    HAVING n < 2 OR dr <> cr OR neg > 0 OR both > 0 OR empty > 0`)
  for (const b of bad) problems.push(`${b.ref}: ${b.n} lines, debits ${b.dr}, credits ${b.cr}${b.neg ? ', negative amounts' : ''}${b.both ? ', a line with both sides' : ''}${b.empty ? ', an empty line' : ''}`)
  record('Every journal balances and its lines are well formed', problems, { journals: num(one(`SELECT COUNT(*) AS n FROM journal_entries`).n) })
}
// 2. Chart of accounts.
{
  const unknown = all(`SELECT DISTINCT l.code AS code FROM journal_entries_lines l LEFT JOIN gl_accounts g ON g.code = l.code WHERE g.id IS NULL`)
  record('Every journal line uses an account in the chart of accounts', unknown.map(u => `unknown account ${u.code}`))
}
// 3. Trial balance per currency.
{
  const problems = [], detail = {}
  for (const c of currencies) {
    const r = one(`SELECT SUM(COALESCE(l.debit, 0)) AS dr, SUM(COALESCE(l.credit, 0)) AS cr FROM journal_entries_lines l JOIN journal_entries j ON j.id = l._parent_id WHERE j.currency = ?`, c)
    detail[c] = { debits: num(r.dr), credits: num(r.cr) }
    if (num(r.dr) !== num(r.cr)) problems.push(`${c}: debits ${num(r.dr)} ≠ credits ${num(r.cr)}`)
  }
  record('The trial balance balances in every currency', problems, detail)
}
// 4. Customer balances against their transactions.
{
  const problems = []
  const accounts = all(`SELECT id, account_number AS number, COALESCE(balance, 0) AS balance FROM accounts`)
  const txByAccount = new Map()
  for (const t of all(`SELECT account_id AS account, direction, amount, balance_after AS after, id FROM transactions WHERE COALESCE(status, 'posted') = 'posted' ORDER BY account_id, id`)) {
    if (!txByAccount.has(t.account)) txByAccount.set(t.account, [])
    txByAccount.get(t.account).push(t)
  }
  for (const a of accounts) {
    const rows = txByAccount.get(a.id) ?? []
    let running = 0
    for (const t of rows) {
      running += t.direction === 'credit' ? num(t.amount) : -num(t.amount)
      if (t.after !== null && t.after !== undefined && num(t.after) !== running) { problems.push(`${a.number}: transaction ${t.id} says balance after ${t.after}, the transactions add up to ${running}`); break }
    }
    if (running !== num(a.balance)) problems.push(`${a.number}: balance ${a.balance}, transactions add up to ${running}`)
    if (num(a.balance) < 0) problems.push(`${a.number}: negative balance ${a.balance}`)
  }
  record('Every account balance equals its transactions, step by step, and none is negative', problems, { accounts: accounts.length })
}
// 5. Customer sub-ledger.
{
  const problems = []
  const sub = new Map(all(`SELECT l.customer_account_id AS account, SUM(COALESCE(l.credit, 0)) - SUM(COALESCE(l.debit, 0)) AS bal
    FROM journal_entries_lines l WHERE l.customer_account_id IS NOT NULL AND l.code IN ('2010', '2020', '2030') GROUP BY l.customer_account_id`).map(r => [r.account, num(r.bal)]))
  for (const a of all(`SELECT id, account_number AS number, COALESCE(balance, 0) AS balance FROM accounts`)) {
    const s = sub.get(a.id) ?? 0
    if (s !== num(a.balance)) problems.push(`${a.number}: balance ${a.balance}, its deposit ledger lines ${s}`)
  }
  record('Every account balance equals its own lines on its deposit ledger account', problems)
}
// 6. Deposits per currency and product.
{
  const problems = [], detail = {}
  for (const c of currencies) for (const [type, code] of Object.entries(DEPOSIT)) {
    const customers = num(one(`SELECT SUM(COALESCE(balance, 0)) AS s FROM accounts WHERE COALESCE(currency, 'ZMW') = ? AND type = ?`, c, type).s)
    const ledger = gl(code, c, 'credit')
    if (customers || ledger) detail[`${c} ${type}`] = { customers, ledger }
    if (customers !== ledger) problems.push(`${c} ${type}: customer balances ${customers}, ledger ${code} ${ledger}`)
  }
  const other = all(`SELECT type, COUNT(*) AS n FROM accounts WHERE type NOT IN ('Everyday', 'Savings', 'Business') GROUP BY type`)
  for (const o of other) problems.push(`${o.n} account(s) of unknown type "${o.type}"`)
  record('Customer balances equal the deposit ledger accounts, per currency and product', problems, detail)
}
// 7. Clearing.
{
  const problems = currencies.filter(c => gl('1950', c, 'debit') !== 0).map(c => `${c}: 1950 ${gl('1950', c, 'debit')}`)
  record('Internal transfer clearing (1950) nets to zero', problems)
}
// 8. ATM cassettes.
{
  const problems = [], detail = {}
  if (tableExists('atms_cassettes')) {
    const cash = new Map(all(`SELECT COALESCE(currency, 'ZMW') AS c, SUM(COALESCE(notes, 0) * COALESCE(denomination, 0) * 100) AS v FROM atms_cassettes GROUP BY COALESCE(currency, 'ZMW')`).map(r => [r.c, num(r.v)]))
    for (const c of new Set([...currencies, ...cash.keys()])) {
      const notes = cash.get(c) ?? 0, ledger = gl('1020', c, 'debit')
      if (notes || ledger) detail[c] = { notes, ledger }
      if (notes !== ledger) problems.push(`${c}: cassettes hold ${notes}, ledger 1020 ${ledger}`)
    }
  }
  record('Notes in ATM cassettes equal cash in ATMs (1020), per currency', problems, detail)
}
// 9. Teller drawers.
{
  const problems = []
  let drawers = 0
  if (tableExists('teller_drawers')) drawers = num(one(`SELECT SUM(COALESCE(expected_cash, 0)) AS s FROM teller_drawers WHERE status IN ('open', 'closing')`).s)
  const ledger = gl('1011', 'ZMW', 'debit')
  if (drawers !== ledger) problems.push(`open drawers expect ${drawers}, ledger 1011 ${ledger}`)
  for (const c of currencies.filter(c => c !== 'ZMW' && gl('1011', c, 'debit') !== 0)) problems.push(`${c}: 1011 holds ${gl('1011', c, 'debit')} (drawers hold kwacha only)`)
  record('Cash expected in open teller drawers equals cash in teller drawers (1011)', problems, { drawers, ledger })
}
// 10. Loans.
{
  const problems = []
  let owed = 0
  if (tableExists('loan_applications')) owed = num(one(`SELECT SUM(COALESCE(outstanding, 0)) AS s FROM loan_applications WHERE status IN ('disbursed', 'repaid')`).s)
  const ledger = gl('1200', 'ZMW', 'debit')
  if (owed !== ledger) problems.push(`loans outstanding ${owed}, ledger 1200 ${ledger}`)
  record('What customers owe on loans equals loans receivable (1200)', problems, { owed, ledger })
}
// 11. Holds.
{
  const problems = []
  if (tableExists('holds')) {
    const now = new Date().toISOString()
    for (const r of all(`SELECT a.account_number AS number, COALESCE(a.balance, 0) AS balance, SUM(h.amount) AS held FROM holds h JOIN accounts a ON a.id = h.account_id
        WHERE h.status = 'active' AND (h.expires_at IS NULL OR h.expires_at > ?) GROUP BY h.account_id HAVING held > balance`, now)) problems.push(`${r.number}: holds ${r.held} exceed balance ${r.balance}`)
  }
  record('No account\u2019s active holds exceed its balance', problems)
}

const ok = checks.every(c => c.ok)
if (json) console.log(JSON.stringify({ ok, database: fileArg, checkedAt: new Date().toISOString(), checks }, null, 2))
else {
  for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`)
    for (const p of c.problems) console.log(`      ${p}`)
    if (c.problemCount > c.problems.length) console.log(`      … and ${c.problemCount - c.problems.length} more`)
  }
  console.log(ok ? `BOOKS OK (${checks.length} checks)` : `BOOKS NOT OK: ${checks.filter(c => !c.ok).length} of ${checks.length} checks failed`)
}
process.exit(ok ? 0 : 1)
