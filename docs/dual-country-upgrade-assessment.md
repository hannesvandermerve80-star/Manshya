# Manshya: dual-country (South Africa and Zambia) upgrade, Phases 1 to 3

Status, 17 December 2026: this document is the assessment only. No code or data has changed for the dual-country upgrade.
Phases 4 to 10 start only after the owner approves the migration strategy in section 4.

Labels used below: **Built** (working code with tests), **Sandbox** (works against a test provider only), **Pending external** (needs a provider contract or credentials), **Needs regulatory approval** (needs a licence or a regulator's decision, which software cannot supply).

## Phase 1: existing software

**Stack:**
- Next.js 16, Payload 4 (beta) and React 19.
- One SQLite database file on a persistent volume.
- Deployed on Railway from `main`.
- Every change goes through a pull request with Semgrep, CodeQL, Trivy, unit tests, a 219-check banking security suite and a migration cut-over check.

**Built:**

| Area | What exists |
|---|---|
| Customers and onboarding | Applications with Zambian NRC or passport, address, employment, source of funds. Staff approval. Business accounts with directors. Existing customers open further accounts without re-entering details. |
| Accounts | Everyday, Savings (with monthly interest) and Business. A commitment (fixed-term) savings plan. Freeze, close and claim flows. |
| Ledger | Double-entry general ledger. Every balance change goes through `post()`, which writes a balanced journal in the same database transaction. Journals and the chart of accounts are immutable. There is a trial balance and reconciliation at `/staff/reports/ledger`, and corrections are made by reversal or adjustment. |
| Holds | Available balance is the balance minus holds. Every debit is checked against the available balance. |
| Money movement | Transfers to saved beneficiaries, Cash Send cash codes, withdrawals, bill payments, scheduled transfers, loans (application, payout, repayment, interest), teller deposits and drawers. |
| ATM | Terminal API, cassettes on the general ledger (1020), and cash events with maker-checker (one user records, another approves). |
| Cards | Card requests and staff issue. A card-network simulator (authorise, capture, reverse, refund). Mastercard Processing card issuing, card details, PIN, physical card and STIP balance: **Sandbox**. |
| Compliance | KYC levels with per-transaction and daily limits, sanctions screening that blocks outflows on a match, structuring and velocity risk flags, a compliance log and export. |
| Security | App PIN and password, OTP by email or SMS (can be turned off with `OTP_VERIFICATION=off`), rate limits, staff roles (super admin, operations, teller, compliance, support, HR), and maker-checker on sensitive staff decisions. |
| Channels | Installable web app, WhatsApp application flow and staff dashboard. |
| FX | Indicative reference rates for 15 currencies. Display only: no money is converted. |

## Phase 2: infrastructure and architecture

### Critical weakness 1: one currency is built into the money engine
- Every amount is an integer in **ngwee**.
- The chart of accounts, limits, KYC thresholds, interest and fees assume kwacha.
- `accounts.currency` exists but is fixed to `ZMW` and is never read by the ledger.

Adding ZAR by switching a label would mix rand and kwacha in the same general ledger accounts. That would produce a meaningless trial balance and real financial misstatement.

### Critical weakness 2: the database cannot meet high availability or disaster recovery
- One SQLite file allows one writer and one instance.
- Disaster recovery is only as good as the volume backups.
- The ledger's correctness relies on SQLite write locking (`BEGIN IMMEDIATE`).

High availability, a geographically separate disaster-recovery site and multiple application instances require a server database (PostgreSQL), with the ledger lock rebuilt on row locks and serialisable transactions.

### Critical weakness 3: hosting is not in South Africa
- Railway has four deployment regions: US West, US East, Europe West and Asia Southeast. None is in Africa.
- Hosting in South Africa needs a provider with a South African region: AWS `af-south-1` (Cape Town), Microsoft Azure South Africa North (Johannesburg) or Google Cloud `africa-south1` (Johannesburg). Disaster recovery can sit in the provider's second South African region where one exists, or in another country if the regulators accept it.
- The Railway project that runs Manshya is not visible in the Railway account currently connected here, so its region and backup schedule could not be checked.

### Other gaps
- No staging environment separate from production.
- OWASP ZAP is listed as mandatory but has no staging target.
- No intrusion detection, WAF or central monitoring beyond the provider's logs.
- No automated backup restore test.
- Staff roles are missing treasury, finance, risk, audit, branch admin and system operator.

## Phase 3: compliance gap analysis

Thresholds and statutes below are a technical starting point and must be confirmed by South African and Zambian legal counsel before they are configured.

Software can supply controls, records and reports. It cannot supply a banking licence, regulator approval, payment-system membership or legal opinions. Those are marked **Needs regulatory approval** or **Pending external**.

| Requirement | South Africa | Zambia | Today | Gap |
|---|---|---|---|---|
| Licence to take deposits | SARB Prudential Authority, Banks Act | Bank of Zambia, Banking and Financial Services Act | None | **Needs regulatory approval** |
| Customer identification | FICA (risk-based CDD, EDD, beneficial ownership, record keeping 5 years) | AML Act / FIC Act Zambia (CDD, EDD) | NRC or passport only, KYC levels | SA ID number validation, proof of address, beneficial ownership for companies, PEP screening, risk rating per customer, EDD workflow, jurisdiction-specific rules |
| Reporting suspicious and cash transactions | FIC (South Africa): STR, CTR above R49,999.99, TPR | FIC (Zambia): STR, CTR thresholds | Risk flags, compliance export | Report generation per jurisdiction. Filing is **Pending external** (goFAML and the Zambian FIC portal). |
| Sanctions | UN, FIC targeted financial sanctions list | UN, Zambian lists | Screening against a list compliance maintains | Automated list feed (**Pending external**), PEP list provider (**Pending external**) |
| Personal information | POPIA (information officer, consent, cross-border transfer s72, breach notice) | Data Protection Act 2021 (registration with the Data Protection Commissioner, cross-border rules) | Partial | Data residency, consent records, data subject requests (PAIA and POPIA), retention schedule, breach register |
| Payments | National Payment System Act, PASA membership, BankservAfrica / PayShap via a sponsor bank | National Payment Systems Act 2007, ZECHL / ZIPSS via a sponsor bank | None | **Pending external** (sponsor bank and scheme participation) |
| Exchange control | SARB Financial Surveillance (Currency and Exchanges Manual for ADs), BoP reporting | Bank of Zambia FX rules | None | Cross-border reporting codes on FX transfers. Acting as an authorised dealer is **Needs regulatory approval**. |
| Conduct and disclosure | FSCA, Conduct Standards, NCA for credit | BoZ consumer protection | Terms pages | Fee schedules per currency, credit agreement disclosures per country |
| Cards | PCI DSS | PCI DSS | No card numbers stored. Mastercard via processor tokens (**Sandbox**). | Scheme and processor contracts are **Pending external**. A PCI assessment is needed for whatever is in scope. |

## 4. Proposed migration strategy (needs owner approval)

### Step A: multi-currency ledger (Phase 4)
1. Add `currency` (ZAR or ZMW) and `jurisdiction` (ZA or ZM) to customers and accounts. Every existing record becomes ZMW and ZM by an additive migration. No existing amount changes.
2. Amounts stay as integers in the currency's minor unit (cents or ngwee). Every posting and journal line carries its currency.
3. The general ledger keeps one chart per currency. The trial balance and reconciliation are run per currency and must balance in each one separately.
4. Cross-currency transfers post two balanced journals: one in the source currency against an FX position account, and one in the target currency against its FX position account. The rate, fee, converted amount and settlement currency are stored on the transfer.
5. Rates are entered by treasury and approved by a second user (maker-checker), with full history. The live reference feed is shown only as guidance.
6. Limits, KYC thresholds, fees and interest become per-currency settings.
7. The cut-over check runs on a copy of existing data before any release.

### Step B: database (before production in South Africa)
Move from SQLite to PostgreSQL with the ledger on serialisable transactions, then rerun the full banking suite and cut-over on PostgreSQL. This is a large change and is best done after Step A on a staging environment.

### Step C: hosting (owner decision, 17 December 2026: AWS Cape Town, af-south-1)
Choose the South African provider and region, then set up:
- staging and production environments
- managed PostgreSQL with high availability, encryption at rest and point-in-time recovery
- a WAF and monitoring
- a tested restore

### Step D: Phases 6 to 10
Run Phases 6 to 10 in the order of the brief. Each phase is its own pull request with tests and its own report.
