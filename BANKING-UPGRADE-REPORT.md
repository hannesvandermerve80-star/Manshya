# Manshya digital banking upgrade: status report (6 December 2026)

## Done and tested
- **No employee can move customer money alone.** Transfers, withdrawals, beneficiaries and balances can only be created by the signed-in customer through server routes. Staff roles have no create/update access to them (tested).
- **Four-eyes approval for staff debits.** A fee or debit adjustment is saved as "waiting for a second approver" and does not touch the balance. A different Operations or Super admin user must approve it; the creator cannot, and the amount, account and reason are locked. Rejections need a reason. Credits (refunds) post immediately. Adjustments cannot be deleted.
- **Ledger.** Balances only change through ledger postings, with idempotency keys and a lock. Tests confirm duplicate and parallel transfers do not double-spend or overdraw, and balances equal the sum of postings.
- **Customer isolation.** A customer cannot read another customer's accounts or transactions, edit balances, or transfer from another account.
- Run the checks with `pnpm test` (unit) and `pnpm test:security` (20 integration checks, all passing).

## Already in the product before this upgrade
ZMW accounts, transfers by account number, withdrawal requests, bill payments, statements (CSV), staff roles, risk flags, notifications, app lock (PIN/passkey), rate limiting, security headers, FX reference rates and quotes.

## Needs outside parties or credentials
- Mobile money (MTN/Airtel), bank payout rails and ZIPSS: need provider agreements and API credentials. Payouts are paid out by staff today.
- Card issuing and processing: needs a card processor/partner. Cards are handled manually.
- SMS one-time codes: need an SMS provider. WhatsApp needs WHATSAPP_* credentials. Email needs a verified Resend domain.
- Bank of Zambia licence number and date; legal review of the Terms.

## Not built yet
- Scheduled and recurring transfers, beneficiary cooling-off period, fixed deposits, online loan applications, printable PDF statements (CSV only), two-person approval for withdrawal payouts.
- A desktop installer does not apply: Manshya is a website and installable web app.
