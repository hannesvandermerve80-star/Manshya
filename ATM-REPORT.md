# Manshya ATM software

An ATM customer screen and host API, connected to the same ledger as the app. Customers need no card and no PIN at the machine.

## How a customer uses it
1. The ATM screen (`/atm`) shows a one-time QR code.
2. In the app: Transact, then Use an ATM. Scan the code. The app shows which machine it is. The customer approves with their password.
3. The ATM unlocks for that customer and account (Everyday or Business) for 3 minutes of inactivity, 10 minutes at most.
4. Withdraw cash (fast cash or any amount in K10 steps), deposit cash (machines with a note acceptor), balance, mini statement, send money to a Manshya account.
5. No app? A cash code made in the app (Transact, Cash code) can be typed on the ATM keypad instead.

## What is wired to the bank
- Withdrawals post to the ledger through `postWithdrawal`; deposits through `postDeposit`; transfers through `postTransfer`. Same balances, statements and notifications as the app.
- If the machine reports that cash was not paid out, the debit is reversed automatically and the notes go back into the cassette count.
- If the machine never reports, the journal entry becomes **Machine did not confirm** after 5 minutes. In Admin, ATM network, ATM transactions, open it, check the cash count or camera, then choose **The machine paid out** or **The machine did NOT pay out**. The second option returns the money and the notes once, records who decided and why, and notifies the customer. Only operations staff can do this.
- The ATM list shows each terminal's connection and cash level (OK, Low, Empty).
- Limits (Railway variables, kwacha): `ATM_WITHDRAW_LIMIT_ZMW` (default 3000 each time), `ATM_DAILY_LIMIT_ZMW` (5000 a day), `ATM_DEPOSIT_LIMIT_ZMW` (10000 each time).
- Five wrong cash codes pause cash codes on that machine for 10 minutes.

## Setting up a machine
1. Admin, ATM network, ATMs: create the terminal (ID, name, address, tick Accepts deposits only if it has a certified note acceptor). It starts with empty cassettes.
2. Generate a key with `openssl rand -hex 24` and paste it into **New terminal key**. It is stored only as a hash. Keep the key for the machine.
3. On the machine, open `/atm` and enter the key once. The machine then reports in every minute.
4. Cash is never typed into the terminal. With the ATM in maintenance, record an ATM cash event (Admin, ATM network, ATM cash events): load, unload or count. A second operations staff member approves it, and only then do the cassettes and the general ledger change together (vault 1010 to cash in ATMs 1020; a count books any shortage or overage to ATM cash differences 1960).

## Hardware: what is real and what is simulated
The screen talks to hardware through `window.manshyaAtmDevice` (`dispense`, `acceptNotes`, `print`), defined in `src/components/atm/device.ts`. Without it the screen uses a simulator that moves no cash. A cash dispenser vendor's runtime must provide that object. Until then this is software only.

## Not built
- **Card and PIN login.** That needs a certified card reader, an encrypting PIN pad, an HSM and a card processor. The earlier ATM_DEPLOYMENT.md in your zip lists these. The QR and cash-code routes avoid storing any PIN.
- Airtime, electricity and bill payments at the ATM (no provider integration).
- Cash deposits are credited at once from the machine's own count. Count the cassettes regularly with a count event: any difference is booked to ATM cash differences (1960) for investigation. The ATM cash table on `/staff/reports/ledger` shows each terminal's cassettes, its last count, and the total against general ledger 1020.
- Receipts print through the browser, or `device.print` if the runtime provides it.

## Test it
Fresh database, then: `BANKING_LIVE=true npx payload run tests/integration/seed-demo.run.ts`, `BANKING_LIVE=true npx payload run tests/integration/seed-atm.run.ts` (loads the test ATM's cash through the ledger), start the server, run `node tests/integration/atm.http.mjs` (21 checks against the real API and ledger).
