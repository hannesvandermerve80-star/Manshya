# Treasury (Phase 9, part 2)

`/staff/reports/treasury`, linked from the staff reports page, for treasury, finance, audit, compliance and super
admins (each with the second sign-in step).

## Treasury transfers (Treasury → Treasury transfers)
Moves between the bank's own accounts, and foreign exchange deals. A **treasury officer records** one; a **different
treasury or finance officer approves** it. Approval posts the journal in the same database transaction. A transfer can
also be rejected with a reason. Decided transfers never change: a correction is a new transfer.

| Kind | Debit | Credit | Currencies |
|---|---|---|---|
| Cash from the vault paid into the settlement bank | 1030 | 1010 | kwacha, rand |
| Cash drawn from the settlement bank into the vault | 1010 | 1030 | kwacha, rand |
| Mobile money float topped up from the settlement bank | 1040 | 1030 | kwacha |
| Mobile money float swept to the settlement bank | 1030 | 1040 | kwacha |
| Card scheme settlement paid from the settlement bank | 2400 | 1030 | kwacha |
| Exchange deal | sell currency: 1970 / bought currency: 1030 or 1010 | sell currency: 1030 or 1010 / bought currency: 1970 | any two different currencies |

- An exchange deal posts **two journals**, one in each currency, against the foreign exchange position (1970). Buying
  US dollars, euros, pounds or francs into the vault (1010) is how foreign banknotes come in for the ATMs; selling
  surplus banknotes works the other way round.
- **Checks at approval:** no account is drawn below zero, and the card scheme is never paid more than is owed (2400). The
  transfer stays waiting until there is enough money, or it is rejected.
- **Not allowed:** customer accounts, ATM cassettes (1020, which change only with notes) and teller drawers (1011,
  which change only with drawer events) are never touched by a treasury transfer.
- When payouts are paused (`PAYOUTS_PAUSED`), nothing can be approved.

## The treasury page
- **Liquidity** per currency: liquid assets (vault, drawers, ATMs, settlement bank, mobile money) against customer
  deposits and the card scheme payable, as a percentage. A ratio below the minimum is shown as a breach. The minimum is
  set per currency with `TREASURY_MIN_LIQUIDITY_PCT_ZMW` and `TREASURY_MIN_LIQUIDITY_PCT_ZAR` (or
  `TREASURY_MIN_LIQUIDITY_PCT` for both; default 20). Treasury and the board decide the figure; it is not a
  regulatory ratio.
- **Foreign currency exposure:** the open position on 1970 per currency, valued in kwacha at the latest approved rate.
- **Banknotes held** per currency, in the vault and in the ATMs.
- **Treasury transfers** waiting for approval, and the 50 most recent decided ones.
- **Cash flow:** money into and out of the liquid accounts per day and currency, for a period of up to 92 days. Moves
  between two liquid accounts count as neither.
- **Exchange rate history:** approved rates, newest first. Rates are still proposed and approved under Exchange rates
  (maker-checker).
- **Liquidity report:** CSV, Excel or PDF. Every export is recorded.
