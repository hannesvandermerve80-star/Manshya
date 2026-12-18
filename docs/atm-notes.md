# ATM notes: K10, K20, K50, K100, K200 and the customer's choice (Phase 7, part 1)

## Denominations
Cassettes hold the current Zambian notes K10, K20, K50, K100 and K200 (Heritage series, 2025; K2 and K5 are now coins). Operations loads, unloads and counts each denomination through ATM cash events. One officer records the event and another approves it, as before. Cash in ATMs (1020) always equals the value of the notes in the cassettes, and the reconciliation checks this.

## Choosing notes at the machine
1. The customer chooses the amount.
2. The machine asks the host for the note mixes it can pay (`POST /atm-api/note-options`). Up to five come back:
   - the fewest notes
   - each single denomination that works
   - a smaller-notes mix
3. The customer picks one, or builds their own mix with + and − for each denomination loaded. The amount still to choose is shown as they go.
4. The withdrawal sends the chosen notes (`notes: { "200": 2, "50": 1, "10": 5 }`). The host checks the mix again in the same database transaction as the debit:
   - only whole notes
   - the exact amount
   - each denomination within what the cassette holds
   - no more than `ATM_MAX_NOTES` notes in total (default 40)

   If any check fails, nothing is taken from the account.
5. A terminal may instead send `denominations: [50, 20]` to pay with those notes only, using the fewest of them. Without either, the machine pays the fewest notes.

Planning is exact: it finds the fewest notes within each cassette's count, including cases a simple largest-note-first plan would miss (K60 from one K50 and three K20s is 3 × K20).

Cash Send codes still pay the fewest notes. The code redeem accepts the same `notes` or `denominations`, so a terminal can offer the choice there too.

## Migration
`20261218_073601_atm_notes_10_200` adds the K10 and K200 columns, starting at 0, so no cassette changes value. It runs in one transaction. Rolling it back is refused once any K10 or K200 note is recorded.

## Cash Send at the machine (part 2)
After the withdrawal PIN, the recipient chooses Any notes (the fewest), K100 and K200, or K10 to K50. If the machine cannot pay the amount in those notes, nothing is used: the code and PIN stay entered, and the recipient chooses again.

## ATM monitoring (part 2)
`/staff/reports/atm` is for operations, compliance, finance and audit staff. For each terminal it shows:
- status and link (online within 2 minutes of a heartbeat, late within 15, otherwise offline)
- notes by denomination, cash value and level (empty, low, or OK)
- today's payouts and deposits, with counts
- failed transactions (reversed or declined)
- payouts still to settle

"Needs attention" lists terminals with payouts to settle, terminals that are offline, low or empty, and terminals in maintenance, most urgent first. Below it is every payout the machine has not confirmed. The figures are worked out in `src/lib/atm-monitoring.ts` and covered by unit tests.
