# Manshya banking platform: technical assessment and development checklist

- **Scope:** Phases 1 and 2 of the enterprise development brief (inspect the existing software; identify missing, incomplete and incorrect modules).
- **Assessed revision:** `main` at `d9c692d` (11 December 2026).
- **Method:** source inspection of all collections, server routes, libraries, tests, workflows and repository documentation; the security integration suite (39 checks) and the anonymous API probe (83 checks) were run on throwaway databases. Production hosting was not inspected (see F8).
- **Status keys:** ✅ built and tested · 🟡 partial · ❌ not built · 🔒 blocked by an outside party (licence, scheme, provider or hardware), whatever code is written.

This file is the living checklist for the programme. Update it in the same pull request as the work it describes.

---

## 1. Summary

Manshya today is a **single-application digital bank for on-us banking**: customers open Everyday, Savings and Business accounts online, staff review applications, and money moves between Manshya accounts through a ledger with idempotency, four-eyes approvals for staff debits and payouts, limits, cooling-off for new recipients, scheduled transfers, savings interest, fixed-deposit locks, loan applications, payouts and repayments. There is a browser-based ATM client (QR and cash-code, no card or PIN), card *requests* (issued by hand until a processor is signed), and staff reporting.

The engineering quality of what exists is good: no staff member can move money alone, posted transactions cannot be edited or deleted, duplicates and races are tested, and every private API refuses anonymous callers.

Against the brief, however, the platform is **far from a complete commercial bank's technology stack**. The three findings that matter most:

1. **The ledger is single-entry (F1).** Customer balances are correct and auditable, but there is no general ledger, no chart of accounts and no contra entries. The bank cannot produce a trial balance, a balance sheet or a reconciliation of customer deposits against cash and bank holdings. Every later phase (finance, ATM and card settlement, merchant settlement, regulatory reporting) depends on this, so it is the right first implementation phase.
2. **Double-spend protection depends on a single server process (F2).** The ledger lock is held in memory. It is correct only while exactly one instance runs on one SQLite file. High availability, which the brief requires, would silently remove the protection.
3. **Launch claims and internal documents disagree (F3).** The owner has confirmed the site stays private until launch and these describe arrangements in progress; they must be true before it goes public. The website states a Bank of Zambia licence and shows Visa, Mastercard and American Express marks; the code connects to no card processor, supports only Visa and Mastercard as networks, and `SECURITY-AND-OPERATIONS.md` contains both "not a production banking system" and "licensed operation" sections.

Of the 24 modules in the brief: **1 is built, 12 are partial and 11 are not built**, and **8 of them are blocked in part by outside parties** no code can replace (licences, scheme membership, processors, HSMs, ATM hardware, national switch membership).

---

## 2. Architecture as built (Phase 1)

### 2.1 Stack and deployment

| Area | As built |
|---|---|
| Application | One Next.js 16 application with Payload CMS 4 (beta), React 19, Tailwind 4. Frontend, staff admin (`/admin`), banking API and ATM API run in the same process. |
| Database | SQLite through `@payloadcms/db-sqlite` (`DATABASE_URL`, default `file:./data/manshya.db`), with versioned migrations under `src/migrations`. A Figma Make hosting mode swaps in platform storage. |
| Hosting | Railway (`railway.json`: Nixpacks build, `pnpm start`). The Manshya Railway project is not in the account connected to this assessment, so volumes, backups and replicas were **not verified**. |
| Background jobs | In-process scheduler (`src/instrumentation.ts`) every 15 minutes for scheduled transfers and savings interest; also callable at `POST /banking-jobs/*` with `CRON_SECRET`. |
| Integrations in code | Resend (email), Twilio (SMS OTP), Web Push (VAPID), WhatsApp Cloud API (account applications), a public FX reference feed (`open.er-api.com` by default). No payment, card, KYC, sanctions or interbank integration. |
| CI and security gates | `.github/workflows/tests.yml` (type check, 19 unit tests, 39 banking security tests, 83-check anonymous API probe) and `security.yml` (Semgrep with pinned rules, CodeQL security-extended, Trivy); CodeRabbit reviews. Merged in PR #2. |

### 2.2 Data model (33 collections)

| Domain | Collections |
|---|---|
| Customers and onboarding | `users`, `applications`, `application-documents`, `otp-challenges`, `whatsapp-sessions`, `push-subscriptions`, `support-requests` |
| Accounts and ledger | `accounts` (types Everyday, Savings, Business; statuses approved, active, frozen, closed), `transactions` (immutable postings), `adjustments` (four-eyes fees, refunds, reversals) |
| Money movement | `deposits` (staff-recorded inbound), `withdrawal-requests`, `bill-payments`, `scheduled-transfers`, `beneficiaries`, `cash-out-codes`, `commitment-fees` |
| Credit | `loan-applications` |
| Cards | `cards` (reference, status, network, processor reference, expiry, channel controls, daily limit; never PAN, CVV or PIN) |
| ATM | `atms`, `atm-sessions`, `atm-transactions` |
| Risk | `risk-flags` (large transfer, rapid transfers, large withdrawal) |
| Staff and content | `admins` (roles: super-admin, operations, teller, support, compliance, hr), `media`, `leaders`, `folders`, `tags`, careers (`vacancies`, `job-applications`, `job-application-documents`, `careers-audit`) |

### 2.3 Money engine (`src/lib/ledger.ts`)

- Every balance change writes an immutable `transactions` row in the same database transaction as the balance update; transfers write two legs sharing a `groupId`.
- Amounts are integers in ngwee; negative balances are refused; fixed-deposit locks block debits.
- Idempotency: transfer, interest and loan-repayment references are unique and checked before posting.
- Serialisation: one in-memory promise chain (`exclusive()`) wraps every posting; ATM note reservation uses a second in-memory lock.
- Controls: per-transfer and daily limits, K 2,000 first-payment cap until a beneficiary has cooled off for 24 hours, risk flags, four-eyes staff debits and two-person payouts.
- Transfers are **on-us only** (Manshya to Manshya). Money enters through staff-recorded deposits and leaves through staff-released withdrawals and bill payments.

### 2.4 Channels

| Channel | As built |
|---|---|
| Website and internet banking | Marketing site plus the customer dashboard (accounts, transfers, beneficiaries, schedules, bills, cards, loans, statements, notifications, security). |
| Mobile | Installable web app (PWA) with app lock (PIN or passkey), push alerts. No native app. |
| ATM | Browser ATM client at `/atm` with terminal key authentication, QR sign-in from the customer app, cash codes, withdraw, deposit, balance, mini statement, transfer, heartbeat, dispense-result reconciliation, cassette accounting. No card reader, PIN pad or HSM. |
| WhatsApp | Account applications by chat. |
| Staff | Payload admin with role-based access, `/staff/reports` with CSV export. |

---

## 3. Gap analysis against the 24 modules (Phase 2)

| # | Module | Status | What exists | What is missing |
|---|---|---|---|---|
| 1 | Core banking system | 🟡 | Accounts, single-entry ledger, transfers, limits, interest, fixed-deposit locks, statements, notifications | General ledger (F1); joint accounts; current accounts with overdraft; account closure workflow; dormancy; standing orders and debit orders (scheduled transfers exist); available vs ledger balance (holds/reservations); interbank transfers |
| 2 | Mobile banking | 🟡 | PWA with the full customer dashboard, app lock, push | Native apps; biometric login (passkey unlock exists); send-to-mobile-number; QR merchant payments; disputes; spending insights |
| 3 | Internet banking | 🟡 | Customer dashboard | Business multi-user access and payment approvals (maker-checker for business customers); corporate banking |
| 4 | ATM software | 🟡 | Browser ATM client, QR and cash-code cardless flows, deposits, mini statement, transfers, dispense reconciliation, simulator-style terminal | 🔒 Card and PIN (needs EMV reader, encrypting PIN pad, HSM, processor); airtime, data and electricity purchases; receipt printing to hardware; tamper detection |
| 5 | ATM management | 🟡 | Terminal registration with hashed keys, heartbeat, cassette notes, settlement of unconfirmed dispenses (two staff) | Replenishment and cash-in-transit workflow; balancing per cycle; remote shutdown; ATM GL accounts and reconciliation (needs F1) |
| 6 | Card management | 🟡 | Card requests, status changes, channel controls, limits, network choice, processor adapter interface (empty) | 🔒 Issuing, PIN, tokenisation, authorisation, clearing, settlement, disputes, chargebacks: all need a processor or sponsor |
| 7 | Visa integration | 🔒❌ | Network value `visa` | Adapter and certification after a sponsor or membership is signed |
| 8 | Mastercard integration | 🔒❌ | Network value `mastercard` | As Visa |
| 9 | American Express integration | 🔒❌ | Logo on the website footer only | Not a supported network in code; Amex issuing and acquiring follow separate commercial arrangements |
| 10 | Payment gateway | ❌ | None | Hosted checkout, payment links, recurring payments, refunds, webhooks; 🔒 acquiring needs a scheme acquirer or processor |
| 11 | Merchant payment system | ❌ | None | Merchant onboarding, accounts, dashboard, settlement, reconciliation |
| 12 | Point-of-sale integration | 🔒❌ | None | Needs certified terminals and an acquiring processor |
| 13 | Branch banking | ❌ | Staff roles only | Branches, cash drawers, teller sessions, end-of-day balancing |
| 14 | Teller management | 🟡 | Teller role; tellers record deposits; two-person payouts | Teller cash drawers, limits per teller, supervisor overrides, end-of-day reconciliation |
| 15 | CRM | 🟡 | Customer profiles, support requests, notifications, applications | Case management, interaction history, segmentation |
| 16 | Loan management | 🟡 | Applications, staff decisions, two-person payout, reducing-balance instalments, repayments with cap and idempotency | Repayment schedules as records, arrears, penalties, collections, early settlement quotes, overdrafts, vehicle and home loans, credit scoring and affordability |
| 17 | Savings and deposits | 🟡 | Savings accounts with goals, monthly interest, fixed-deposit locks | Notice deposits, maturity and automatic renewal, early-withdrawal penalties, recurring deposits |
| 18 | Treasury | ❌ | FX reference rates and quote requests | Liquidity, positions, nostro management, FX dealing |
| 19 | Finance and general ledger | ❌ | None (F1) | Chart of accounts, journals, trial balance, financial statements, period close, reconciliations |
| 20 | Fraud and risk | 🟡 | Risk flags, limits, cooling-off, velocity counts | Rules engine, case management, device risk, account-takeover detection, scoring |
| 21 | Compliance | ❌ | `compliance` staff role | 🔒 KYC verification provider, sanctions and PEP screening lists, AML monitoring rules, regulatory returns |
| 22 | Bank administration portal | ✅ | Payload admin with roles, four-eyes and two-person controls | Dashboards listed in section 14 of the brief (most need F1) |
| 23 | Reporting and BI | 🟡 | `/staff/reports` with CSV export | Financial statements, portfolio, ATM and card volumes, scheduled regulatory reports |
| 24 | API and integration management | ❌ | Environment variables per provider | Provider registry, credential vault, sandbox and production separation, webhook processing, integration logs, retry and status tracking |

---

## 4. Findings, in priority order

| ID | Severity | Finding | Why it matters | Recommendation |
|---|---|---|---|---|
| F1 | Critical | **Single-entry ledger.** Balances and postings exist only per customer account. Deposits, withdrawals, fees, interest and loans have no contra entry, and there is no chart of accounts. | A bank must show where every kwacha sits: customer deposits are a liability matched by cash, bank balances and loans. Without double entry there is no trial balance, no balance sheet, no ATM, card or merchant reconciliation and no regulatory reporting. | Phase 3: add a general ledger beside the existing postings (section 6). |
| F2 | High | **In-memory ledger and cassette locks; single SQLite file.** | Running two instances (for availability or during a rolling deploy that overlaps) lets two requests spend the same balance. SQLite on one volume also limits recovery options. | Phase 3: enforce no-overdraw in the database (conditional balance update), keep the lock as a second line. Phase 14: move to a managed PostgreSQL with point-in-time recovery. |
| F3 | Medium (pre-launch) | **Public claims and internal documents disagree.** The site states a Bank of Zambia licence (no number shown) and shows Visa, Mastercard and American Express marks. No card processor is connected and Amex is not a supported network. `SECURITY-AND-OPERATIONS.md` has both "not a production banking system" and "licensed operation" sections. | Customers and the regulator rely on what the site says. Card-scheme marks are licensed and normally require an agreement with the scheme. | The owner confirmed (11 December 2026) that the site is not public and these claims describe arrangements in progress. Before launch: publish the licence number, show card marks only where an agreement exists, and reconcile the operations document. |
| F4 | High | **Staff sign-in is password-only; customer OTP can be switched off** (`OTP_VERIFICATION=off`). | Staff accounts approve and release payments. Password-only access is the most common route to fraud in bank back offices. | Phase 11: MFA (passkeys or TOTP) for every admin role; alert when OTP is off in production. |
| F5 | Medium | **Rate limiting is in memory per instance.** | Limits reset on restart and do not hold across instances. | Phase 11: shared store (database or Redis). |
| F6 | Medium | **No interbank or mobile-money rails.** Inbound money is recorded by staff; outbound is released by staff. | Customers cannot pay or be paid from other banks or mobile wallets without manual staff work. | Phase 10, after F1: integration layer with sandbox adapters; 🔒 needs clearing or aggregator agreements. |
| F7 | Medium | **No available-balance holds.** | ATM reservations, card authorisations and pending payments need funds held before posting. | Phase 3/5: holds table reducing available balance; ledger balance unchanged until posting. |
| F8 | Medium | **Hosting, backups and disaster recovery not verifiable from this assessment.** | A bank must prove it can restore data. | Owner: grant access to the Manshya Railway project, or confirm volume backups, retention and a tested restore. |
| F9 | Low | **FX rates come from a free public feed.** | Fine as a reference rate; not for dealing. | Keep the "reference rate" labelling; treasury feed in Phase 10. |
| F10 | Low | **Documentation drift.** Several root-level reports overlap and partly contradict each other. | New engineers and auditors read the wrong state. | Keep this file as the single checklist; retire or update the older reports as phases complete. |

---

## 5. Outside dependencies (no code can replace these)

- **Bank of Zambia:** licence confirmation and approvals for card issuing, ATMs, agent and payment services.
- **Card schemes:** Visa and Mastercard membership or a BIN sponsor; American Express through a separate agreement; scheme certification for each product.
- **Card processor:** issuing and acquiring processing, PIN management, tokenisation, 3-D Secure.
- **Security hardware and certification:** HSM, PCI DSS assessment (QSA), PCI PIN for ATMs.
- **ATM estate:** certified ATMs with EMV readers and encrypting PIN pads, a switch connection, cash-in-transit and servicing contracts.
- **National payment systems:** clearing and RTGS participation, or a sponsor bank (confirm the current schemes and membership rules with the Bank of Zambia).
- **Mobile money and bill payments:** aggregator or direct operator agreements.
- **Compliance data:** a KYC or identity verification provider, and sanctions and PEP list provider.

Sandbox credentials for these will be supplied later. Until then, every adapter is built against a mock that is clearly labelled as simulated and can never post a provider-confirmed transaction.

---

## 6. Phase 3: double-entry general ledger (approved; in review in PR #5)

**Goal:** every financial event produces a balanced journal in the same database transaction as today's posting, so the bank can produce a trial balance and reconcile customer balances to the general ledger at any time.

**Design:**

- New collections, all immutable through the API (create through the ledger only, never update or delete):
  - `gl-accounts`: chart of accounts with code, name and type (asset, liability, equity, income, expense). It is seeded with the minimum set: customer deposits per product (Everyday, Savings, Business), cash in vault, cash in ATMs, settlement bank, loans receivable, interest expense, fee income, interest income, suspense.
  - `journal-entries` (header: reference, source event, posted at, source transaction group) and `journal-lines` (GL account, debit or credit, amount, optional customer account).
- `post()` in `src/lib/ledger.ts` gains a mapping from each posting type to its contra account. For example: a deposit debits the settlement bank or cash in vault (by method) and credits customer deposits; a fee debits customer deposits and credits fee income; interest debits interest expense and credits customer deposits; a loan payout debits loans receivable and credits customer deposits.
- Invariant checked before commit: the sum of debits equals the sum of credits for every journal. If not, the whole posting rolls back.
- **Database-level overdraw guard (F2):** debit with a conditional update (balance minus amount only where the balance covers it). The in-memory lock stays as a second line.
- Backfill: one opening journal per existing account, dated at cut-over, balancing customer deposits against a "migration suspense" account, which operations then clears against real bank and cash statements.
- Reports: trial balance, and a reconciliation that proves, for every product, that the sum of customer balances equals the matching GL liability.

**Effect on balances, approvals and audit history:**

- Customer balances: unchanged.
- Approvals: unchanged (four-eyes and two-person rules stay where they are).
- Audit history: gains journals; existing postings are never edited.
- New risk: every posting writes more rows, and a mapping error now stops a posting instead of letting it through. That is the intended safe failure, and it needs testing for every posting type.

**Tests to add before merging:**

- a balanced journal for every posting type (deposit, withdrawal, transfers, payments, fees, refunds, reversals, adjustments, interest, loan payout and repayment, ATM)
- trial balance nets to zero
- customer balances reconcile to GL per product
- an unbalanced journal is refused
- concurrent debits cannot overdraw with the lock disabled, proving the database guard
- the backfill is idempotent

---

## 7. Development checklist (brief phases)

| Phase | Scope | Status |
|---|---|---|
| 1 | Inspect the existing software and document the architecture | ✅ This document |
| 2 | Identify missing modules and technical problems | ✅ Sections 3 and 4 |
| 3 | Database and core banking engine: general ledger, database overdraw guard, holds | 🟡 General ledger, cut-over and overdraw guard in review (PR #5); holds next |
| 4 | Financial ledger and transaction processing: reversals linked to originals, exception queue, period close | ❌ |
| 5 | Customer banking: joint accounts, standing and debit orders, account closure, dormancy | ❌ |
| 6 | ATM software and management: replenishment, balancing, ATM GL, simulator test suite | 🟡 Cardless ATM exists |
| 7 | Card management and network adapters (mock first) | 🟡 Adapter interface exists; 🔒 |
| 8 | Mobile and internet banking: business users and approvals, disputes, insights | 🟡 |
| 9 | Branch, teller, loans, savings, accounting | 🟡 Loans and savings partial |
| 10 | Merchant payments and the integration layer (mock adapters, credential configuration, webhooks, logs) | ❌ |
| 11 | Compliance, fraud and cybersecurity: staff MFA, shared rate limits, AML rules, sanctions screening adapter | 🟡 Partial controls |
| 12 | End-to-end integration testing | 🟡 Security and probe suites exist |
| 13 | Sandbox environment for the supplied credentials | ❌ |
| 14 | Deployment, monitoring, backup and disaster recovery (managed PostgreSQL, restore drills) | ❌ F8 |

Automated tests and scans are not a security certification, and no module is marked complete until its tests pass.
