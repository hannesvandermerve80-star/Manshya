# Fraud scoring and payment velocity (Phase 8, part 2)

Every payment a customer sends out is scored in real time, inside the same ledger transaction that would post it.
Scoring never moves money: a stopped payment posts nothing and reserves nothing.

## What is scored

Customer-initiated payments that leave the customer: transfers to other customers (app and ATM), withdrawal requests to
another bank or mobile money, bill payments and Cash Send codes. Not scored: moves between the customer's own accounts,
scheduled transfers (set up earlier from a trusted device), card payments (they have their own controls), staff postings.

## Signals and points

| Signal | Points |
|---|---|
| 3 or more payments in 10 minutes | 20 |
| Amount 5 times the customer's usual (median of 90 days) / 10 times | 25 / 35 |
| Large amount (half the large-amount threshold or more) with no payment history | 15 |
| First payment to this recipient | 15 |
| Device first seen in the last 3 days (not the customer's first device) | 20 |
| Email or mobile number changed in the last 3 days | 30 |
| No payments for 90 days or more | 15 |
| Leaves less than 10% of the available balance | 15 |
| Between midnight and 5am (Lusaka) | 10 |
| Account opened in the last 30 days | 10 |

Amount-based signals only count from `FRAUD_AMOUNT_FLOOR` (K 1,000 / R 750).

## Decisions

- **Below 40** (`FRAUD_REVIEW_SCORE`): the payment goes through.
- **40 to 69**: the payment goes through and compliance gets a **fraud-review** flag with the score and reasons.
- **70 or more** (`FRAUD_BLOCK_SCORE`), or more than `FRAUD_MAX_PAYMENTS_10MIN` (6) payments in 10 minutes or
  `FRAUD_MAX_PAYMENTS_HOUR` (15) in an hour: the payment is **stopped**. The customer gets an in-app message and an email.
  Compliance gets one **fraud-blocked** flag per payment (a retry adds no second flag).

## Releasing a stopped payment

A compliance officer opens the fraud-blocked flag under **Banking operations → Risk flags**, checks with the customer
on contact details the bank already held, records a note (at least 10 characters) and sets it to **cleared**. The server
records who cleared it and when. The same payment (account, channel, recipient, amount) then goes through once within
`FRAUD_RELEASE_HOURS` (24). The release is used up in the same transaction as the payment. A cleared flag cannot be
reopened.

## Effect on money, approvals and audit

No change to balances, postings, the general ledger or limits. A stopped payment is refused before it reaches `post()`.
Flags, scores, reasons and releases are an audit trail; the migration refuses to roll back once fraud flags exist.

## Deployment notes

- Migration `fraud_scoring` adds columns to risk flags and `contactChangedAt` to users. Existing flags are kept.
- Customers have no contact-change date until they next change their email or mobile number.
- Settings are optional: `FRAUD_REVIEW_SCORE`, `FRAUD_BLOCK_SCORE`, `FRAUD_MAX_PAYMENTS_10MIN`, `FRAUD_MAX_PAYMENTS_HOUR`,
  `FRAUD_AMOUNT_FLOOR_ZMW`, `FRAUD_AMOUNT_FLOOR_ZAR`, `FRAUD_RELEASE_HOURS`.
- Compliance must watch the fraud-blocked queue: a stopped customer waits until someone clears it.
