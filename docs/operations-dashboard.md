# Operations dashboard (Phase 9, part 1)

`/staff/reports/operations`, linked from the staff reports page. It is for super admins, operations, finance,
treasury, compliance and audit (each signed in with the second step). Pick a period of up to 92 days; days follow
Lusaka time.

| Section | What it shows | Source |
|---|---|---|
| Customers and accounts | New registrations (Zambia / South Africa); active accounts now, per currency; all accounts by status; customer balances now in kwacha and rand (closed and declined accounts excluded) | Users, accounts |
| Money in and out | Deposits and withdrawals per currency, transaction count, transactions per day, loan repayments | Customer postings (transactions) |
| Loans | Applications by status, amount paid out, amount outstanding on loans paid out | Loan applications |
| Risk and failures | Payments flagged by fraud scoring (open, escalated, scored 70+); declined card payments, failed bill payments, rejected withdrawal requests, declined ATM transactions, incoming payments with no matching account, returned payouts | Risk flags and each payment record |
| Payment settlements | Balances now on the settlement bank (1030), mobile money (1040), card scheme payable (2400) and suspense (1900) accounts; payment gateway messages in the period by status | General ledger, gateway messages |
| Revenue and expenses | Movements in the period on each income (4xxx) and expense (5xxx) account, per currency, and the net result | General ledger journals |

Checks built in: customer balances on the dashboard equal the customer deposit accounts on the general ledger
(2010 + 2020 + 2030), and revenue and expenses equal the ledger movements. Operating costs that are not booked in this
system (salaries, premises) do not appear.

Exports (CSV, Excel, PDF) carry the totals only, with no customer details. Every export is recorded in staff security
events. A period that has more than 100 000 records of one kind must be split.
