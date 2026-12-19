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

## Step 2: what is built
- **Cassettes** (ATMs → Cassettes): each ATM has up to 16 cassettes, each with a position (as labelled in the machine),
  currency, banknote, capacity and status (in service, fault, removed). The notes in each are booked only by the ledger
  (cash events and the machine); a form never writes them, and code that sends different notes is refused.
- **Layout rules:** changing the layout needs the ATM in maintenance; a cassette holding notes cannot change currency or
  banknote, or be removed, until unloaded; marking a cassette faulty or removed is allowed at any time and stops payouts
  from it. A banknote must exist in that currency (for example GBP 5, 10, 20, 50).
- **Cash events by cassette:** load, unload and count lines name cassettes by position. Loads are refused beyond a
  cassette's capacity; a count must list every cassette. One journal per currency moved: load vault 1010 to ATM cash
  1020, unload the reverse, count differences to 1960, each in the cassette's currency. Snapshots of the cassettes before
  and after are kept on the event, and differences per currency.
- **Payouts and deposits:** payouts take notes from cassettes in service only (fullest first) and never more than they
  hold; deposits fill the emptiest cassette in service (notes that do not fit stay booked in a full one; an unknown
  banknote goes to a reject-bin row). Notes always move in the posting's currency.
- **Reconciliation:** cash in ATMs (1020) equals the notes in cassettes for every currency (ZMW, ZAR, USD, EUR, GBP,
  CHF), shown per currency on `/staff/reports/ledger`; ATM monitoring shows every cassette and flags empty, low (under
  20% of capacity or 20 notes) and faulty ones.
- **Rand:** the rand book now has a vault (1010), ATM cash (1020) and cash differences (1960) for South African ATMs.
  Rand accounts still cannot take cash at a counter; rand notes move only with a cassette.
- **Migration:** each ATM's kwacha notes became cassettes K10 to K200 holding exactly the same notes (so 1020 still
  matches without any journal); pending cash events were carried over as cassette lines.
- **Fix:** a "cash not paid" settlement now returns every note of the payout, including K10 and K200 (before, only K20 to
  K100 were returned, so such settlements failed).

## Step 3: what is built
- **ATM country:** each ATM has a country (Zambia or South Africa; existing machines are Zambian). It decides the home
  currency and which foreign banknotes the machine may pay (cash currency permissions).
- **Currency choice** (`cash-currencies`): the machine lists the banknote currencies it holds in cassettes in service.
  Each is marked available, or unavailable with the reason (not allowed in this country, no exchange rate right now).
  The customer chooses; the machine never changes currency on its own.
- **Quote** (`cash-quote`): amount in whole units of the chosen currency, in multiples its banknotes can make (US$5,
  K10…), the notes (fewest, a suggested mix, or the customer's own mix, checked against the cassettes), the rate (only an
  approved, fresh one), the exchange fee, the approved ATM fee and the total debit. Limits (per withdrawal, per day,
  available funds) apply to the total debit in the account's currency, fees included. Rand limits: `ATM_*_ZAR`.
  The quote is held for `ATM_QUOTE_SECONDS` (default 60) and stored as an ATM cash quote.
- **Withdrawal** (`cash-withdraw`): uses the quote once, in one database transaction with the debit, the journals, the
  notes leaving the cassettes and the ATM transaction (authorised). Refused, with nothing moved, if the quote is used,
  expired, for another account or machine, or the machine is out of service. The ATM transaction keeps the cash currency
  and amount, the fees and the quote.
- **Journals:** same currency: account against ATM cash (1020), ATM fee to fee income (4100). Converted: in the account
  currency, account against the FX position (1970), exchange fee to FX income (4300), ATM fee to 4100; in the banknote
  currency, the FX position (1970) against ATM cash (1020) with the notes.
- **Cash not paid** (machine report or staff resolution): the full debit (cost and both fees) comes back, both journals
  are mirrored and the notes return to the cassettes of their currency, once.
- **Quick kwacha withdrawal** (no quote): kept only for kwacha accounts at Zambian machines with no ATM fee in force;
  otherwise the machine asks for a quote, so fees are always shown before approval.
- **ATM screens:** currency → amount → notes → summary (rate, cost, exchange fee, ATM fee, total, time left) →
  confirm; an expired quote offers a new one. The receipt shows the currency, rate, fees and total debit.

## Step 4: what is built
- **Global network page** (`/staff/reports/atm/global`, period up to 92 days, Lusaka days): machines and connections per
  country; activity (withdrawals, cash paid per banknote currency, deposits); fee and FX revenue per account currency
  (from completed payouts only: a reversed payout returned its fees); declined, reversed and unsettled payouts.
- **Map:** each ATM can have a latitude and longitude (ATMs → Location). The page plots them (no outside map service,
  so nothing about the network leaves the bank); green in service, red not.
- **By country and city:** machines, connected, in service, cash held per currency, and for each banknote currency how
  many machines can pay it now (online, in service, a cassette in service with notes).
- **Cash forecast:** per machine and currency, notes in cassettes in service divided by the average paid out per day in
  the period; days left and the date it empties; critical under 2 days, soon under 5.
- **Exports:** terminals, cash forecast, transactions, and fees and FX revenue, each as CSV, Excel (.xlsx) or PDF, for
  the chosen period. No customer names; accounts show their last four digits. Spreadsheet formulas are neutralised.
  Every export is recorded in staff security events. Generated in the app (no new packages). Up to 50 000 transactions
  per report; a longer period must be split.
- **Roles:** super admin, operations, finance, treasury, compliance and audit.

## Step 5: what is built
- **Hardware abstraction layer** (`src/components/atm/hal.ts`): the screen talks to the machine through CDM, CIM, PTR
  services (XFS device classes). Three back ends: the vendor runtime (`window.manshyaAtmDevice`), the **device bridge**
  (a local agent driving CEN/XFS, protocol in `docs/atm-device-bridge.md`, loopback only), and the simulator.
- **Three payout outcomes:** paid, not paid (no note left the cassettes: refunded at once) and **unknown** (presented
  but not taken and retracted, a jam, the device stopped answering). Unknown payouts are never refunded or completed on a
  guess: the machine reports them and they wait as unconfirmed for staff, who settle them after a count. Before this
  step a device error was treated as "not paid" and refunded.
- **ISO 8583** (`src/lib/iso8583.ts`): codec for the 1987 ASCII format (MTI, primary and secondary bitmaps, fixed,
  LLVAR and LLLVAR fields), mapping of 0100 authorisation, 0220 completion, 0400/0420 reversal, 0200 refund
  (processing 20) and 0800 echo to the existing card operations, and response codes (00, 51, 61, 14…). Card data
  fields (2, 14, 35, 36, 45, 52, 55) are refused; the card is identified by the processor token in field 48 (tag TK).
- **ISO 8583 sandbox adapter** (`CARD_NETWORK=iso8583-sandbox`, `POST /card-network/iso8583`): same HMAC signing as the
  mock adapter; answers with the ISO response. Refused in production. MACs (fields 64/128) and network key management
  are not built: they come with a real network connection and a signed contract.
- **Network simulator** (`scripts/iso8583-sim.mjs`): sends echo, authorisation, completion, refund, authorisation and
  reversal to a sandbox deployment and prints each response.
- **Languages:** each ATM lists the languages it offers (ATMs → Languages); English always. French, Portuguese and
  Afrikaans are complete for the screen texts covered; Bemba, Nyanja and isiZulu are drafts for native-speaker review
  before use. Covered: start screen, menu, withdrawal steps and summary, payout, receipt, balance, idle warning, screen
  titles. Messages from the bank's server stay in English for now.

## Regulatory note
Paying out banknotes other than the country's own currency requires exchange-control approval: in Zambia from the Bank of
Zambia, in South Africa as or through an authorised dealer under the SARB's Financial Surveillance Department. The
permission switch records that approval; legal counsel must confirm what each approval allows before it is switched on.

## Effect on money
Step 1 moves no money and changes no existing posting: it adds books, settings and the quote calculation only.

Step 3 adds two new kinds of posting, both through `post()` with balanced journals. A withdrawal from a quote takes the
quoted total from the account, never more; ATM cash (1020) falls by exactly the notes paid, in their currency. Fee income
(4100) and FX income (4300) rise by the fees shown. The FX position (1970) carries the converted amount in both
currencies, for treasury to manage. Nothing changes for existing kwacha withdrawals while no ATM fee is approved.
