# Staff roles: who can reach what in the back office

Every staff right also needs a session confirmed with two-step sign-in (docs/staff-mfa.md). A **super admin** can do
everything a role can. Collections a role cannot read are hidden from its menu. Money is never changed by editing a
record: all money moves go through the ledger with its own role and two-person rules.

## The roles
| Role | Works on |
|---|---|
| Super admin | Everything. Manages super admins and bank admins. |
| Bank admin | Staff administration: creates staff accounts, sets roles and branches, resets two-step sign-in, for every role except super admin and bank admin. Reads the oversight reports, staff security events and security incidents. **No customer records.** |
| Operations | Applications, payments, withdrawals, ATMs, teller supervision at every branch. |
| Branch admin | Supervises the tellers of **one branch** (the branch on their staff account): approves vault floats, large counter cash and drawer counts for drawers at that branch only. Reads customers and their money records, like a teller. |
| Teller | Counter cash and deposits. A teller with a branch on their staff account always opens drawers at that branch. |
| Compliance | Risk flags, restrictions, sanctions, KYC, incidents (closes them), reports. |
| Risk | Fraud and risk monitoring: reads customers, accounts, transactions, holds, card transactions, devices, sign-ins, payment rail messages, restrictions and the ledger; reviews and clears risk flags; reads the exposure and liquidity reports. Does not restrict accounts or release stopped payments (compliance). |
| Support | Customer enquiries, read-only customer records. |
| HR | Vacancies and job applications. |
| Treasury | Exchange rates, ATM fees, treasury transfers, liquidity. |
| Finance | General ledger and reports, approves treasury transfers. |
| Audit | Read-only records and logs. |
| System operator | The ATM network (status, configuration, terminal keys; never the cash, which moves only through the ledger), payment rail messages, ATM sessions and transactions; records and updates technical security incidents (cannot close them). **No customer records.** |

## Customer data (read)
| Records | Ops | Compliance | Risk | Support | Teller | Branch admin | Finance | Treasury | HR | Audit | Bank admin | System operator |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Customers (users) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | | | ✓ | | |
| Accounts, transactions | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | | ✓ | | |
| Holds | ✓ | ✓ | ✓ | ✓ | | | ✓ | | | ✓ | | |
| Card transactions | ✓ | ✓ | ✓ | ✓ | | | | | | ✓ | | |
| Applications | ✓ | ✓ | | ✓ | | | | | | ✓ | | |
| ID and address documents | ✓ | ✓ | | | | | | | | ✓ | | |
| Beneficiaries, cards, bill payments, withdrawal requests, scheduled transfers, loan applications, notifications | ✓ | ✓ | | ✓ | | | | | | ✓ | | |
| Cash Send codes | ✓ | ✓ | | ✓ | ✓ | ✓ | | | | ✓ | | |
| Devices, sign-in events | ✓ | ✓ | ✓ | ✓ | | | | | | ✓ | | |
| Customer enquiries | ✓ | ✓ | | ✓ | | | | | | ✓ | | |
| Teller drawers and movements | ✓ (all) | ✓ (all) | | | own | own branch | | | | | | |

## Changing customer data
- **Customers:** operations and compliance edit; only a super admin deletes. Operations can create a customer.
- **Applications:** operations and compliance edit (decisions keep their own checks); only a super admin deletes.
- **Customer enquiries:** support, operations and compliance answer; only a super admin deletes.
- **Risk flags:** compliance and risk review and clear them.

## Staff accounts
- A **super admin** creates any staff account and sets any role.
- A **bank admin** creates staff accounts and changes roles and branches for every role except super admin and bank
  admin. It cannot change anyone's email or password: people reset their own password from the sign-in page. It cannot
  edit, promote or reset a super admin or another bank admin.
- **Nobody changes their own role**, super admins included. Another administrator does it.
- Only a super admin deletes a staff account.
- Every staff account created, and every change of role or branch, is recorded as a staff security event
  (`staff-created`, `staff-role-changed`) with who did it.
- A super admin resets anyone's two-step sign-in except their own. A bank admin resets it for the staff it manages.

## Finance, ledger and oversight (read)
- General ledger (chart of accounts, journals): operations, compliance, risk, finance, treasury, audit, bank admin.
- Deposits, adjustments, commitment fees, ATM cash events: as before, plus finance and audit.
- Risk flags, screening matches, account restrictions: compliance, risk, operations, audit.
- Payment rail (gateway) messages: operations, compliance, risk, system operator, audit.
- ATMs: operations, teller, branch admin, compliance, support, finance, audit, bank admin, system operator read;
  operations, teller and system operator update the configuration. ATM sessions: operations, compliance, system
  operator, audit.
- Compliance log and sanctions list: compliance and audit.
- Security incidents: compliance, operations and system operators record and update them; risk, bank admin and audit
  read; only compliance (or a super admin) closes one; nobody deletes. Register and exports at
  `/staff/reports/incidents`.
- Treasury transfers: treasury records them; a different treasury or finance officer approves or rejects (approval posts
  the journal); finance, audit, compliance, bank admin and risk read; nobody deletes. See `docs/treasury.md`.
- Settlement reconciliations: treasury or finance record a statement and work on it (its preparer only); a different
  treasury or finance officer approves or rejects it; operations, risk, audit, compliance and bank admin read; nobody
  deletes. Overview, detail and exports at `/staff/reports/settlement`. See `docs/settlement-reconciliation.md`.
- Exchange rates: treasury proposes and approves; operations, compliance, finance, audit, bank admin and risk read.
- ATM fees, cash currency permissions, ATM cash quotes: as before, plus bank admin (and risk for currency permissions).
- Staff security events: compliance, audit and bank admin.

## Staff pages
One list in `src/lib/staff-access.ts` decides who opens each page and its exports; the reports dashboard and the admin
welcome panel show only the pages a role can open. A super admin opens all of them.

| Page | Roles |
|---|---|
| Staff queue | operations, compliance |
| Teller desk | teller, branch admin, operations |
| Operations summary (`/staff/reports`) | operations, compliance, risk, teller, branch admin, finance, treasury, audit, bank admin |
| Transactions export (every transaction with its account number) | operations, compliance, risk, teller, branch admin, finance, audit |
| Ledger, financial statements, operations dashboard | operations, compliance, risk, finance, treasury, audit, bank admin |
| Treasury | treasury, finance, risk, compliance, audit, bank admin |
| Settlement reconciliation | treasury, finance, operations, risk, compliance, audit, bank admin |
| Security incidents | compliance, operations, system operator, risk, audit, bank admin |
| ATM monitoring | operations, compliance, finance, audit, system operator, bank admin |
| Global ATM network and exports | operations, compliance, risk, finance, treasury, audit, system operator, bank admin |
| Payment gateway | operations, compliance, system operator |
| Compliance report | compliance |
| KYC reviews due | compliance, audit |
| Production readiness | bank admin, system operator, compliance, audit |

Before this change the operations summary and the transactions export were open to every staff role except support,
so HR and treasury could download every transaction with its account number. Both now use the list above.

## Site content
- Site images (media): anyone views; only operations and HR upload, change or delete.
- Leadership profiles: operations. Vacancies and job applications: HR.
