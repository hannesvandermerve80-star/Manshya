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

## Added in the second pass (all covered by `pnpm test:security`, 28 checks)
- **Two-person payouts.** Customer withdrawals and bill payments now need one staff member to approve and a different one to release the payment. The same person cannot do both.
- **New-recipient protection.** The first payment to someone you have not paid before is capped at K2,000 (`NEW_RECIPIENT_LIMIT_ZMW`) until they have been a saved beneficiary for 24 hours (`COOLING_OFF_HOURS`). Changing a saved beneficiary's account number starts a new waiting period.
- **Scheduled and recurring transfers** (once, weekly, monthly). Customer-only, password confirmed, same limits and checks as a normal transfer, stops after 3 failed tries, each run is sent exactly once. The server runs due transfers every 15 minutes. A scheduler may also call `POST /banking-jobs/run-scheduled` with `Authorization: Bearer $CRON_SECRET` (set `CRON_SECRET` in Railway, 24+ characters).
- **Printable statement.** Open it from Statements and use Print > Save as PDF. Shows opening and closing balance, total money in and out, masked account number and the date generated.
- **Fixed deposits.** A customer can lock a savings account for 30 days to 5 years. Money cannot leave before the date, the lock can be extended but never shortened, and staff cannot change it. No interest is added automatically.
- **Loan applications.** Customers apply online; staff record a decision with a note and the customer is notified. A decision never moves money.

## Not built yet
- Interest calculation and payment for savings and fixed deposits.
- Loan disbursement, repayment schedules, interest and arrears. Staff handle these under a signed loan agreement outside the ledger.
- Mobile money, ZIPSS and card processor connections (need provider agreements).
- A server-generated PDF file. The printable statement relies on the browser's Save as PDF.
- A desktop installer does not apply: Manshya is a website and installable web app.

## Live exchange rates
The site checks for new rates every 30 seconds while a page is open and shows "Live" only when the provider itself published within the last 5 minutes; otherwise it shows "Last published" with the time. The free default feed is published once a day, so it will show "Last published". For live rates, add these Railway variables (server-side only; do not share the key in chat): `FX_API_KEY`, and `FX_RATES_URL` set to your provider's USD-base latest-rates address with `{KEY}` where the key goes (for example `https://openexchangerates.org/api/latest.json?app_id={KEY}`). Optional: `FX_REFRESH_SECONDS` (default 30 with a key). Open Exchange Rates and ExchangeRate-API style responses are supported. Check that your plan includes ZMW and the update frequency you need.

Exact addresses for `FX_RATES_URL`:
- Open Exchange Rates: `https://openexchangerates.org/api/latest.json?app_id={KEY}`
- ExchangeRate-API: `https://v6.exchangerate-api.com/v6/{KEY}/latest/USD`
Both have free tiers that update about once a day. Paid plans update more often; choose one whose update interval and ZMW coverage meet your needs.

## Website content pass (6 December 2026)
- New pages: **Status** (`/status`, live checks only, no invented uptime history), **Fees and rates** (`/fees-and-rates`) and **Accessibility statement** (`/accessibility-statement`). The old "will be published when we launch" notices are gone.
- Removed claims about things Manshya does not do today: investing and digital assets, AI assistant and money coach, open banking, credit cards and buy now pay later, multi-currency accounts, early salary access and overdrafts, payroll and invoicing, merchant payments, developer APIs, quantum-safe security, voice banking, and "once we are licensed" wording.
- Personal, Borrow, Business, Corporate, Wealth (now savings), Insure, Technology and the home page now describe only what the system does.
- Still for the owner: the sample figures in the decorative dashboard pictures on the home page, the Leadership names and photographs (added in /admin), and the Fees page if you decide to charge fees.

## One app (mobile design adopted)

`/app` and `/dashboard` now render the same app: the attached Manshya mobile design (purple theme, bottom nav on phones, sidebar on desktop, light and dark mode) with real data and the existing security (PIN or fingerprint lock, idle sign-out). Demo figures, prototype labels and unverifiable claims from the design were removed or replaced with real account data. Checked in a production build at 390px and 1280px: sign-in, Home, Transact, Accounts, Cards and Profile screens, with no console errors. Not tested on a real phone or in dark mode screens one by one.

## Savings interest and loan payouts

- **Savings interest:** paid monthly into active savings accounts on the daily closing balance, at the yearly rate in `SAVINGS_INTEREST_RATE_PCT`. Unset or zero means no interest is paid. Each account gets one `INT-<account>-<YYYY-MM>` posting per month, so re-running cannot pay twice. It runs every 15 minutes with the scheduler and at `/banking-jobs/run-interest`.
- **Loan payout:** an approved loan is paid out by a different operations staff member than the one who approved it. They enter the yearly rate and confirm the signed agreement. The credit is posted through the ledger in the same database transaction as the status change, and the monthly instalment and total are worked out (reducing balance, rounded up).
- **Repayments:** the customer repays from the Loans screen, confirming their password. The balance owed is worked out from the ledger (total agreed minus repayments posted), a retried tap is ignored, and a payment above the balance owed is refused. The loan becomes "Fully repaid" at zero.
- **Tests:** 30 security and ledger checks pass, including both of these flows.
- **Still not built (needs outside accounts):** mobile-money deposits and payouts, card processing, card artwork.

## Up to three accounts

A customer can hold at most three accounts: one Everyday, one Savings plan and one Business account. The limit is enforced on the account record, so no screen or script can go around it, and a closed or declined account frees its slot. Customers with more than one Savings account from before keep them.
The first account comes from the application. The others are requested inside the app once the first is approved: an Everyday or Business request goes to staff as "pending approval" (Business asks for the business name and registration number, to be checked before approval), then a first deposit activates it. A Savings plan opens straight away from the Save screen once an Everyday or Business account is active.
