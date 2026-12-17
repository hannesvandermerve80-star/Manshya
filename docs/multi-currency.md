# Multi-currency: South African rand (ZAR) and Zambian kwacha (ZMW)

Phase 4 of the dual-country upgrade (see `dual-country-upgrade-assessment.md`).

## Rules
- **One currency per account.** An account's currency is set when it is opened and never changes. Records made before this release are ZMW, and customers are Zambia (ZM).
- **One currency per journal.** A journal that touches a customer account is in that account's currency, and `writeJournal` refuses a journal that would mix currencies. Journals that do not touch a customer account (ATM and teller cash, cut-over) are kwacha.
- **Separate books.** The trial balance and reconciliation run per currency at `/staff/reports/ledger`. Rand and kwacha are never added together.
- **Kwacha-only services.** Cash (vault, teller drawers, ATMs), cash codes and Cash Send, mobile money, Zambian billers, loans and cards are kwacha only in this release. The rand book has no cash, loan or card accounts, so a rand posting cannot reach them: it is refused before anything changes, and card or Cash Send holds are refused before anything is reserved.
- **What rand accounts can do:**
  - take deposits by bank transfer
  - send and receive transfers, including across currencies
  - pay out to a bank account
  - pay fees
  - earn savings interest (same rate setting as kwacha)

## Who may hold which currency
`ACCOUNT_CURRENCIES_ZM` and `ACCOUNT_CURRENCIES_ZA` (comma separated) set the currencies each country's customers may open accounts in. The default is the home currency only. Holding a foreign-currency account is subject to exchange control in both countries, so set these only to what legal counsel and the regulators allow. Per currency, a customer holds at most one Everyday, one Savings plan and one Business account.

## Transfers between currencies
1. Treasury enters a customer rate for one direction (for example ZAR to ZMW): "1 ZAR = rate ZMW", up to 8 decimals. With it come a fee in basis points, a minimum fee in the sending currency, and where the rate came from.
2. A **different** treasury officer (or super admin) approves or rejects the rate. After that decision the rate cannot be changed or deleted. Replacing a rate means entering a new one, and every rate stays as history (Treasury > Exchange rates).
3. A transfer uses the newest approved rate for its direction, read under the ledger lock, and only within `FX_RATE_MAX_AGE_HOURS` (default 24) of approval. With no usable rate the transfer is refused.
4. The customer sends an amount in their currency and the fee is added on top in that currency. The recipient gets `floor(amount × rate)` in theirs. The arithmetic uses integers only.
5. Two journals are written, one per currency, each balanced:
   - In the sending currency: debit the customer deposit account (amount plus fee), credit Foreign exchange position (1970) for the amount, and credit Foreign exchange income (4300) for the fee.
   - In the receiving currency: debit Foreign exchange position (1970) and credit the customer deposit account.
6. Both transaction records keep the rate, the rate reference, the amounts, the fee and both currencies.

Foreign exchange position (1970) shows the bank's open position in each currency. Treasury squares it with the dealing bank, and those settlement postings are a later phase.

## Limits
Transfer limits, KYC limits, the new-recipient limit and the large-amount flag are set per currency: `NAME_ZMW` and `NAME_ZAR`, in major units (for example `TRANSFER_LIMIT_ZAR`). A customer's rand and kwacha outflows count against their own currency's limits. The rand defaults are placeholders for compliance to set:

| Setting | ZMW default | ZAR default |
|---|---|---|
| TRANSFER_LIMIT / TRANSFER_DAILY_LIMIT | 20,000 / 50,000 | 15,000 / 40,000 |
| NEW_RECIPIENT_LIMIT | 2,000 | 1,500 |
| RISK_LARGE_AMOUNT | 10,000 | 7,500 |
| KYC_BASIC_PER_TX / _DAILY | 1,000 / 2,000 | 750 / 1,500 |
| KYC_STANDARD_PER_TX / _DAILY | 20,000 / 50,000 | 15,000 / 40,000 |
| KYC_ENHANCED_PER_TX / _DAILY | 200,000 / 500,000 | 150,000 / 400,000 |

## Staff roles added
- Treasury: exchange rates.
- Finance: ledger reports.
- Audit: read-only access to the ledger and rates.

## Migration
`20261217_143654_multi_currency` makes these changes:
- adds `journal_entries.currency`, with existing journals set to ZMW
- indexes `accounts.currency`, with empty values set to ZMW
- adds `users.jurisdiction`, with existing users set to ZM
- adds the FX fields on transactions
- adds the `fx_rates` table

No amount or balance changes, and the migration runs in one transaction. Rolling it back is refused once any rand account, rand journal, South African customer, rate or conversion exists. The cut-over check (`tests/integration/gl-cutover.run.ts`) passes on a database built by the previous release and upgraded.

## Not in this release
The following are in later phases:
- a consolidated statement across currencies
- currency selection for Savings plans in the app (the server already accepts it)
- treasury settlement postings
- rand cash, cards and loans
- South African onboarding (SA ID, proof of address), which is needed before ZA customers can be onboarded

## Gateway credits and currency (fixed in Phase 5)
The payment gateway's rails (EFT and mobile money) carry kwacha only. An incoming credit addressed to a rand account goes to suspense (1900, kwacha book) for operations to allocate or send back. It is never credited 1:1 into rand.
