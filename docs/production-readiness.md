# Production readiness report (Phase 10, part 4)

Status on 19 December 2026, after Phases 1 to 10. This report says plainly what is built, what only works against a
test provider, what is waiting on an outside party, and what needs a licence or a regulator's approval. Nothing here
is a security certification or a legal opinion. Automated scans are not a penetration test.

**Labels**
- **Built:** working code with automated tests.
- **Sandbox:** works against a test provider only.
- **Pending external:** needs a provider contract, credentials or infrastructure that the code cannot create.
- **Needs regulatory approval:** needs a licence, registration or approval.
- **Not met:** a requirement of the brief that is not satisfied yet.

## 1. The readiness page
`/staff/reports/readiness` is for bank admins, system operators, compliance and audit. The running bank checks itself
and lists blockers, warnings and passes. It never shows a secret's value. The areas are:

| Area | What it checks |
|---|---|
| Platform | Production build, secret strength, database a local file on persistent storage, WAL mode, hosting region, client address header |
| Ledger | Full reconciliation, whether money services are on, payouts paused |
| Security | Staff two-step sign-in, at least two super admins, first-admin password removed, customer codes on and deliverable, open critical incidents |
| Backups | Settings, a recent backup that passed the books audit, the off-site copy (always a warning: the app cannot see it) |
| Operations | Fresh approved rand and kwacha rates, settlement reconciliations on time, South African contact details, scheduler |
| Integrations | Each one labelled live, sandbox only, waiting on a provider, or not set up |

Logic is in `src/lib/readiness.ts`, tested by `tests/readiness.test.mjs`. Check this page before launch and after
every configuration change.

## 2. Status by area of the brief
| Area | Built (where) | Status | Needed |
|---|---|---|---|
| Hosting in South Africa (brief §3) | Runs on Railway, which has four regions: US West, US East, EU West, Southeast Asia | **Not met** | Move to AWS Cape Town (`af-south-1`), the owner's decision of 17 December 2026. Needs the PostgreSQL step below first or alongside. |
| Database for high availability (§3) | One SQLite file, one writer. Measured about 45 postings a second (`docs/performance.md`) | **Not met** for high availability | PostgreSQL with row-level locking for the ledger (Step B of the dual-country assessment). |
| Backups (§3) | Encrypted, checked, automatic backups; restore with checks; recovery drill (`docs/backup-recovery.md`) | **Built** (needs `BACKUP_DIR` and `BACKUP_ENCRYPTION_KEY` set) | — |
| Disaster recovery in a second region (§3) | Restore runbook and drill | **Pending external** | Storage in a second region for the encrypted copies, plus a standby. Provider volume backups switched on. |
| Monitoring, WAF, intrusion detection (§3) | Status endpoint, structured logs, staff security events, readiness page | **Pending external** | Provider WAF or edge rate limiting, central log monitoring and alerting. |
| Multi-currency ZAR and ZMW (§5) | Per-currency books, cross-currency transfers on approved rates with maker-checker, foreign cash books (`docs/multi-currency.md`) | **Built** | — |
| Core banking (§6) | Double-entry ledger, holds, limits, loans, interest, scheduled transfers, reversals, teller drawers | **Built** | — |
| Onboarding and KYC (§7) | Per-country onboarding, SA ID check, risk rating, enhanced due diligence by a second person, sanctions screening, KYC reviews (`docs/kyc-onboarding.md`) | **Built** | Sanctions and PEP list feeds (**pending external**). Filing to the FICs (**pending external**). |
| Payments in and out (§8) | Internal transfers, Cash Send, withdrawals, bill payments; payment gateway framework with idempotent provider messages | Internal: **Built**. Bank rails: **Pending external** | A sponsor bank and scheme participation (PASA/BankservAfrica, ZECHL/ZIPSS), and a provider adapter with credentials. |
| Cards (§8) | Holds, authorise, capture, refund, controls, limits; Mastercard Processing issuing | **Sandbox** | Card scheme and processor agreements, production keys, a PCI DSS assessment of what is in scope. |
| ATMs (§8) | Terminal API, multi-currency cassettes on the ledger, cash events with maker-checker, monitoring, device bridge, ISO 8583 sandbox | **Built** for the bank side; the network connection is **Sandbox** | ATM hardware or network provider integration. Paying foreign cash needs **exchange-control approval** (off by default). |
| Security and fraud (§9) | Staff two-step sign-in, device confirmation, fraud scoring, account restrictions, incident register with regulator deadlines, rate limits | **Built** | An independent penetration test. Edge rate limiting. |
| Administration and treasury (§11–12) | 13 staff roles, maker-checker throughout, operations dashboard, treasury transfers, liquidity and exposure, settlement reconciliation | **Built** | Finance to agree the approval rules and the minimum liquidity percentage. |
| Testing (§14) | See section 4 | **Built**, except the items marked pending | Penetration test; OWASP ZAP against a staging environment. |

## 3. Needs regulatory approval (software cannot supply these)
- **Banking licences:** South African Reserve Bank (Prudential Authority) and the Bank of Zambia. Manshya does not hold
  either. The site must not claim one.
- **Payment system participation:** National Payment System Act (South Africa) and National Payment Systems Act
  (Zambia), normally through a sponsor bank.
- **Exchange control:** foreign cash at ATMs and cross-border transfers (SARB Financial Surveillance; Bank of Zambia).
- **Data protection registrations:** the Information Regulator (POPIA) and Zambia's Data Protection Commissioner,
  including approval for cross-border processing, because the hosting will be in South Africa for Zambian customers'
  data.
- **Financial intelligence registrations:** for reporting to both FICs.
- **Card scheme membership or sponsorship.**
- **Incident reporting deadlines:** confirmed with compliance and counsel. The register's defaults are in
  `docs/security-incidents.md`, and the Bank of Zambia period is marked "confirm".

## 4. Testing required by brief section 14
| Test | Where | Status |
|---|---|---|
| ZAR account testing | Security suite (multi-currency, onboarding per country); books scenario | Built |
| ZMW account testing | Security suite; books scenario | Built |
| Cross-currency transfers | Security suite (multi-currency); books scenario with hand-worked figures | Built |
| FX calculations | `tests/golden.test.mjs` against independent exact results; `tests/currency-fx.test.mjs` | Built |
| Account balance verification | `scripts/verify-books.mjs` (independent SQL audit); books scenario | Built |
| Double-entry verification | Audit checks 1 to 3; app reconciliation; cut-over check in CI | Built |
| Transaction reconciliation | Settlement reconciliation; gateway report; ledger page | Built |
| ATM integration | Security suite ATM checks; `tests/atm-*.test.mjs`; ISO 8583 sandbox | Built (sandbox network) |
| Payment gateway sandbox | Security suite gateway checks (mock adapter) | Sandbox |
| Penetration testing | — | **Pending external:** independent tester |
| API security | `tests/integration/api-probe.mjs` (every private collection and staff page, anonymously); Semgrep, CodeQL, Trivy on every PR | Built (automated) |
| Backup and recovery | `tests/backup.test.mjs`; recovery drill in the security suite | Built |
| Disaster recovery | Drill to a fresh file. A second-region restore is not possible until the infrastructure exists | Partly **pending external** |
| Performance and load | `scripts/load-test.mjs`, `tests/integration/ledger-load.run.ts`; results in `docs/performance.md` | Built (repeat on staging) |
| Regulatory controls | Security suite: KYC limits, sanctions blocks, restrictions, maker-checker, incident deadlines, staff role matrix | Built |

Every pull request runs:
- the unit tests;
- the banking security suite (about 240 checks, including the books scenario, the recovery drill and the ledger load);
- the migration cut-over check;
- Semgrep, CodeQL and Trivy.

## 5. Go-live blockers
Blockers the readiness page shows on today's production settings (expected):
1. **Hosting region:** Railway has no African region.
2. **Backups:** off until `BACKUP_DIR` and `BACKUP_ENCRYPTION_KEY` are set.
3. **Possibly customer codes:** if email or SMS is not configured.

Blockers outside the page:
4. **Licences and approvals** in section 3.
5. **A sponsor bank, payment rails and card agreements** for money to move outside Manshya.
6. **An independent penetration test** and a ZAP scan of a staging environment.
7. **PostgreSQL and the move to AWS Cape Town,** with a rehearsed cut-over proven equal by the books audit.

## 6. Launch checklist (settings)
| Setting | Why |
|---|---|
| `NODE_ENV=production`, `PAYLOAD_SECRET` (32 or more characters) | Refuses sandbox adapters; secures sessions |
| `DATABASE_URL=file:/data/…` on the persistent volume | Money services refuse anything else |
| `BACKUP_DIR`, `BACKUP_ENCRYPTION_KEY` (key also held outside the provider) | Automatic encrypted backups |
| `RESEND_API_KEY` and `EMAIL_FROM`, or Twilio | Customer codes, new-device confirmation, alerts |
| Remove `ADMIN_PASSWORD` after the first sign-in; at least two super admins | No standing first-admin password; no single point of failure |
| `NEXT_PUBLIC_ZA_PHONE`, `NEXT_PUBLIC_ZA_ADDRESS` | South African pages |
| `TREASURY_MIN_LIQUIDITY_PCT_ZMW` / `_ZAR`, `RECON_OVERDUE_DAYS` | Treasury and finance decisions |
| `PAYMENT_GATEWAY`, `CARD_NETWORK`, `CARD_PROCESSOR` | Only once a provider contract exists. Sandbox adapters are refused in production. |
| Confirm the proxy sets `x-real-ip`; add edge rate limiting or a WAF | The per-address rate limits depend on it |

Then:
1. Run `node scripts/verify-books.mjs` on the database and `node scripts/dr-drill.mjs` against it.
2. Open `/staff/reports/readiness` and confirm no blockers remain other than those in section 5.
