# Independent verification of the money (Phase 10, part 1)

Brief section 14 asks for financial calculations "tested against independent expected results". There are three
layers, each independent of the code it checks.

## 1. Golden results for the calculations
`scripts/golden/generate.py` works out expected results in Python, with exact decimal and rational arithmetic. It was
written from the stated rules, not from the TypeScript. It writes `tests/golden/financial-vectors.json`, about 1,800
cases with a fixed seed, and `tests/golden.test.mjs` checks the application's functions against that file:

| Calculation | Rule | Cases |
|---|---|---|
| Currency conversion (`quote`) | fee = max(minimum, ceil(amount × bps / 10 000)); received = floor(amount × rate) | 400 |
| Foreign cash at ATMs (`cashQuote`) | cost = ceil(cash / rate); FX fee on the cost; plus the ATM fee | 393 |
| Inverse rate shown to customers | 1 / rate, rounded half up to 8 decimals | 200 |
| ATM fee | fixed + ceil(base × bps / 10 000) | 200 |
| Loan instalment | ceil(P × r / (1 − (1 + r)^−n)), r = yearly rate / 12; at 0%, ceil(P / n) | 414 |
| Savings interest | floor(sum of daily closing balances × rate / 100 / 365) | 200 |

Regenerate the file only when a rule changes on purpose: `python3 scripts/golden/generate.py > tests/golden/financial-vectors.json`.

### Finding: loan instalments were one ngwee too high in some cases (fixed)
The instalment used floating point. Whenever the exact instalment is a whole number of ngwee, floating point lands a
hair above it and rounding up adds a ngwee. In a sweep of 72,300 term combinations (rates 0% to 60% in steps of 0.25%,
terms of 1 to 60 months, five amounts), 59 instalments were one ngwee too high. For example, K1,200.00 over one month at
1.25% is exactly K1,201.25, but was charged K1,201.26. The instalment is now worked in exact integer arithmetic
(`src/lib/loans.ts`) and matches the independent results in every case.
- **Loans already paid out keep their booked terms.** Nothing stored changes.
- Completing a payout that was booked with one of the earlier formulas still uses the instalment actually booked (the
  journal is checked), so the receivable and the loan record stay equal.

## 2. An auditor that reads the database directly
`scripts/verify-books.mjs` checks the books straight from the SQLite file with SQL. It uses none of the application's
code (no Payload, no `src/lib`) and Node's built-in `node:sqlite`, so it adds no dependency. It is read-only.

```
node scripts/verify-books.mjs /data/manshya.db          # human-readable; exit code 0 = books OK
node scripts/verify-books.mjs /data/manshya.db --json   # machine-readable
```

It checks:
1. every journal balances and its lines are well formed;
2. every line uses an account in the chart;
3. the trial balance balances per currency;
4. every account balance equals its transactions, step by step, and none is negative;
5. every account balance equals its own deposit-ledger lines;
6. customer balances equal the deposit ledger accounts per currency and product;
7. internal clearing (1950) is zero;
8. ATM cassette notes equal 1020 per currency;
9. open teller drawers equal 1011;
10. loans owed equal 1200;
11. no account's holds exceed its balance.

Use it on production's database file, on every backup before trusting it, and on a restored copy during a recovery
drill.

### Finding: the loan record's "still owed" did not move with repayments (fixed)
On the security suite's database, the auditor found loans whose record still showed the full amount owed after
repayments.
- **The cause:** the repayment posted inside the ledger transaction, but the loan record was updated afterwards, and
  only by the app's repayment route. Any other caller, or a failure between the two steps, left the record stale. The
  operations dashboard sums this field, so it could overstate loans outstanding.
- **The fix:** `postLoanRepayment` now updates what is owed, and marks the loan repaid at zero, in the same transaction
  as the posting.
- **What did not change:** customers' balances, the ledger, and the amount owed shown to customers. The customer page
  already worked it out from the ledger.

The suite's database also contains rows written directly by tests that probe edge cases (for example 501 one-ngwee
correction rows). The auditor flags those, as it should, which is why it runs on its own scenario database below rather
than on the suite's.

## 3. A day of business checked against hand-worked figures
`tests/integration/books-scenario.run.ts` runs a dual-country day on its own throwaway database:
- kwacha and rand accounts for a Zambian and a South African customer;
- cash and bank deposits, an own-account transfer;
- a kwacha-to-rand transfer at a rate approved under maker-checker;
- withdrawals in both currencies;
- a loan paid out and two instalments repaid;
- savings interest;
- a treasury move from the vault to the settlement bank.

It then checks 14 figures worked out by hand in its header comment (four customer balances, nine ledger balances and
the loan record), the application's own reconciliation, and the independent audit above.

The security suite runs it as one check, on a separate database file created and migrated for it. The same check
tampers with one balance on a copy of that database and confirms the auditor reports it, so the audit is not vacuous.
