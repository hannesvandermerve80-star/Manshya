# Settlement reconciliation (Phase 9, part 3)

Statements from the settlement bank, the mobile money operators and the card scheme are matched against the ledger
accounts that mirror them:

| Account | Statement from | Currencies |
|---|---|---|
| 1030 Settlement bank account | the settlement bank | kwacha, rand |
| 1040 Mobile money settlement | the mobile money operator | kwacha |
| 2400 Card scheme settlement payable | the card scheme | kwacha |

**A reconciliation never posts.** It only reads journals. A difference it finds is corrected with the existing tools:
an adjustment against suspense, or a treasury transfer. The correction then shows up on the next reconciliation.

## Recording a statement (Treasury → Settlement reconciliations → Create)
Treasury or finance enter:
- the account and currency;
- who issued the statement, and the statement number (each statement is recorded once per account);
- the period (YYYY-MM-DD, Lusaka time, at most 92 days, not in the future);
- the opening and closing balances;
- the lines as CSV.

The CSV has a header row naming `date`, `reference` and `amount` (or `credit` and `debit`), plus an optional
`description`. Columns can be in any order. Dates are YYYY-MM-DD. The statement must add up: opening plus lines equals
closing.

**Signs are from our books' side.** Positive means the account goes up in our books: money into the settlement bank or
mobile money float, or more owed to the card scheme. Negative means it goes down: payouts, charges, or the scheme being
paid.

```
date,reference,amount,description
2026-12-01,DEP-EFT123456,50000.00,Customer EFT
2026-12-01,CHG-0001,-25.00,Service fee
```

## Matching
Matching runs when the statement is recorded, again on each edit, and again at approval. A line or journal is never
used twice. The rules, in order:
1. **By hand.** The preparer writes one match per row, for example `3, 4 = JE-120, JE-121`. The lines and the journals
   must add up to the same amount.
2. **By reference.** A line matches a journal when the line's reference equals one of the journal's keys. The keys are
   the journal reference, its group, the transaction reference, the payment provider's reference, and a treasury
   transfer's external reference. A key of 6 or more characters found in the line's reference or description also
   counts, and so does the line's reference (6 or more characters) found in the journal's narrative. Either one
   journal has the same amount, or several journals sharing that key add up to the line, as in a batch settlement.
3. **By amount and date.** The same amount within 3 days, when it is the only candidate both ways.

The candidates are the account's journals in the period, plus the items still outstanding on the previous approved
reconciliation. Its outstanding statement lines come in as C1, C2… and its outstanding journals come in as they are.
Journals already matched by an approved reconciliation are left out.

## The result
- **Our books at period end:** the account's balance at the end of the last day.
- **In our books, not on the statement:** for example, payments made on the last day that the bank shows tomorrow.
- **On the statement, not in our books:** for example, bank charges or interest not booked yet.
- **Unexplained difference** = (our books − statement closing) − (in our books, not on the statement − on the
  statement, not in our books). A clean reconciliation has zero.

## Approval (maker-checker)
The preparer explains each unmatched line or journal, one per row: `L3: bank charges, adjustment ADJ-12 requested` or
`JE-120: paid on the 31st, on the next statement`. Only the preparer works on an open reconciliation.

A different treasury or finance officer approves it or rejects it (a rejection needs a reason). Approval needs:
- every unmatched line and journal explained;
- if there is an unexplained difference, a difference note from the preparer saying what it is and how it will be
  cleared (it is then shown as "approved with a difference");
- statements reconciled in date order. Approval is refused when an approved reconciliation of the same account already
  covers this period or a later one.

Approval runs under the ledger lock and re-computes the match, so two approvals cannot claim the same journal. Decided
reconciliations never change, and nobody deletes them.

## Pages
`/staff/reports/settlement`, for treasury, finance, operations, audit, compliance and super admins (with the second
sign-in step), shows:
- each account's balance in our books, how far it is reconciled, and whether it is **overdue**: its last approved
  reconciliation ended more than `RECON_OVERDUE_DAYS` days ago (default 7), or it has never been reconciled;
- recent reconciliations, with their unexplained differences.

Each reconciliation has its own page with the summary, the unmatched lines and journals with their explanations, and
the matches. It downloads as CSV, Excel or PDF, and every export is recorded.
