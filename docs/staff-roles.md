# Staff roles: who can reach what in the back office

Every staff right also needs a session confirmed with two-step sign-in (docs/staff-mfa.md). A **super admin** can do
everything a role can. Collections a role cannot read are hidden from its menu. Money is never changed by editing a
record: all money moves go through the ledger with its own role and two-person rules (unchanged here).

## Customer data (read)
| Records | Operations | Compliance | Support | Teller | Finance | Treasury | HR | Audit |
|---|---|---|---|---|---|---|---|---|
| Customers (users) | ✓ | ✓ | ✓ | ✓ | | | | ✓ |
| Accounts, transactions | ✓ | ✓ | ✓ | ✓ | ✓ | | | ✓ |
| Holds | ✓ | ✓ | ✓ | | ✓ | | | ✓ |
| Applications | ✓ | ✓ | ✓ | | | | | ✓ |
| ID and address documents | ✓ | ✓ | | | | | | ✓ |
| Beneficiaries, cards, card transactions, bill payments, withdrawal requests, scheduled transfers, loan applications, notifications | ✓ | ✓ | ✓ | | | | | ✓ |
| Cash Send codes | ✓ | ✓ | ✓ | ✓ | | | | ✓ |
| Customer enquiries | ✓ | ✓ | ✓ | | | | | ✓ |

## Changing customer data
- **Customers:** operations and compliance edit; only a super admin deletes. Operations can create a customer.
- **Applications:** operations and compliance edit (decisions keep their own checks); only a super admin deletes.
- **Customer enquiries:** support, operations and compliance answer; only a super admin deletes.

## Finance, ledger and oversight (read)
- General ledger (chart of accounts, journals): operations, compliance, finance, treasury, audit.
- Deposits, adjustments, commitment fees, ATM cash events: as before, plus finance and audit.
- Risk flags, screening matches, compliance log, sanctions list, gateway messages, ATM sessions: as before, plus audit.
- Security incidents: compliance and operations record and update them; audit reads; only compliance (or a super admin) closes one; nobody deletes. Register and exports at `/staff/reports/incidents` for compliance, operations, audit and super admins.
- Treasury transfers: treasury records them; a different treasury or finance officer approves or rejects (approval posts the journal); finance, audit and compliance read; nobody deletes. Treasury page and liquidity exports at `/staff/reports/treasury` for treasury, finance, audit, compliance and super admins. See `docs/treasury.md`.
- Settlement reconciliations: treasury or finance record a statement and work on it (its preparer only); a different treasury or finance officer approves or rejects it; operations, audit and compliance read; nobody deletes. Overview, detail and exports at `/staff/reports/settlement` for treasury, finance, operations, audit, compliance and super admins. See `docs/settlement-reconciliation.md`.
- ATM cash quotes: read by operations, compliance, treasury, finance and audit; written only by the server.
- Global ATM reports and exports (`/staff/reports/atm/global`, `/staff/reports/atm/export`): super-admin, operations, finance, treasury, compliance and audit. Exports carry no customer names (accounts as last four digits) and each one is recorded as a staff security event (`report-exported`).
- Staff security events: compliance and audit.

## Site content
- Site images (media): anyone views; only operations and HR upload, change or delete (before: any signed-in user,
  customers included).
- Leadership profiles: operations. Vacancies and job applications: HR. Exchange rates: treasury (maker-checker).

## Unchanged
Roles are assigned only by a super admin. Staff pages keep their own role checks (staff queue: operations and
compliance; teller desk: teller and operations; reports as listed on the dashboard).
