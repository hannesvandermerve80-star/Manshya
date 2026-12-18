# Multi-currency ATM system

Goal (from the Global Multi-Currency ATM brief): a customer at a Manshya ATM in Zambia, South Africa or a later market
chooses the currency of their cash, sees the exchange rate, fees and total before approving, and receives exact notes.

## Where Manshya stands (before this work)
Already built and kept: terminal registration with keyed terminal keys; cardless QR and login-code sessions approved in
the app; withdrawals with the customer choosing notes (K10 to K200); Cash Send codes; deposits on certified
acceptors; transfers, balance and mini statement; cassette cash on the general ledger (1020) with maker-checker loads,
unloads and counts; "cash not paid" recovery; ATM monitoring; fraud scoring and velocity limits; staff two-step
sign-in and role-based access. Gaps: ATMs held kwacha only; no currency choice, FX quote or ATM fees; no global
dashboard; no hardware abstraction (XFS) or card-network (ISO 8583) adapters; English only.

## Delivery plan
1. **Currency foundation (this step).** Ledger books for banknote currencies; treasury-approved cash rates and ATM fees;
   per-country foreign-cash permissions; the quote engine.
2. **Multi-currency cassettes.** Cassettes of any currency and denomination per ATM (capacity, notes, faults); loads,
   unloads and counts per currency; 1020 reconciled per currency; low and empty alerts per cassette.
3. **Withdrawal engine and ATM screens.** Currency choice (only what the ATM holds and the country allows), amount,
   quote locked for 60 seconds, fee disclosure, confirmation, exact notes, receipt; cardless QR with currency; offering
   another currency without switching automatically; no double debit or double dispense.
4. **Global ATM dashboard and reports.** Countries, cities, map, currency availability, cash forecasting, FX revenue,
   fees, failures, reversals; CSV, Excel and PDF exports by role.
5. **Integration framework.** Hardware abstraction layer (XFS/CEN-XFS vendor adapters behind one interface; simulator
   first); card-network adapter interface for ISO 8583 via an acquiring processor; multilingual screens.
   Real hardware and network connections need certified devices, a processor contract and keys in an HSM: the software
   provides the interfaces and the simulator, not the certifications.

## Step 1: what is built
- **Ledger currencies:** ZMW and ZAR (account currencies) plus USD, EUR, GBP and CHF (banknote-only). A banknote-only
  journal may use only Cash in ATMs (1020), ATM cash differences (1960), Foreign exchange position (1970) and Suspense
  (1900): never a customer, fee or loan account. Each book has its own trial balance and reconciliation check, and
  appears on `/staff/reports/ledger` once it has activity. Adding another currency is one entry in `src/lib/currency.ts`
  (ISO code, name, symbol, banknotes); no schema change.
- **Cash rates:** treasury enters "1 ZMW = x USD" (or from ZAR) under Exchange rates, with the FX fee (margin) in basis
  points and a minimum; a second treasury officer approves. Rates older than `FX_RATE_MAX_AGE_HOURS` are never used.
- **ATM fees** (Treasury → ATM fees): per country, banknote currency and account currency, a fixed fee plus basis points
  of the amount taken, in the account currency. Maker-checker. No approved fee means no fee.
- **Cash currency permissions** (ATM network → Cash currency permissions): a country's own currency is always allowed.
  Any other banknote currency needs compliance to record the exchange-control approval reference and switch it on,
  approved by a second compliance officer. The newest approved decision is in force. **Off by default.**
- **Quote engine** (`src/lib/atm-fx.ts`): for an ATM in a country, an account currency and a banknote amount, returns
  the rate (and the inverse "1 USD = 27.40 ZMW"), the cost of the notes, the FX fee, the ATM fee and the total debit.
  Integer arithmetic only; the cost is rounded up so the bank never sells below the approved rate.

## Regulatory note
Paying out banknotes other than the country's own currency requires exchange-control approval: in Zambia from the Bank of
Zambia, in South Africa as or through an authorised dealer under the SARB's Financial Surveillance Department. The
permission switch records that approval; legal counsel must confirm what each approval allows before it is switched on.

## Effect on money
Step 1 moves no money and changes no existing posting: it adds books, settings and the quote calculation only.
