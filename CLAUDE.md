@AGENTS.md

# Banking software engineering and security rules

Manshya is a banking platform. These rules apply to every change, by people or by AI assistants, and take priority over speed.

## Development

- Follow the existing architecture and coding standards.
- Never change financial business logic (ledger, transfers, withdrawals, loans, interest, scheduled transfers, fees, ATM settlement, account limits) without first understanding its effect on balances, approvals and audit history. Explain that effect in the pull request.
- Work on a branch and open a pull request. Never push directly to `main`: `main` deploys to production.

## Mandatory security tools

- **Semgrep:** scans source code on every pull request (`.github/workflows/security.yml`).
- **CodeQL:** static security analysis on every pull request and weekly.
- **Trivy:** scans dependencies, secrets and configuration.
- **OWASP ZAP:** tests a staging deployment. Never point it at production.
- **CodeRabbit:** reviews every pull request (`.coderabbit.yaml`).

## Mandatory testing

Run and pass before asking for a merge:

- Unit tests: `pnpm test`
- Security integration tests on a throwaway database:
  `BANKING_LIVE=true DATABASE_URL=file:/tmp/sec.db PAYLOAD_SECRET="test-$(openssl rand -hex 24)" pnpm payload run tests/integration/security.run.ts`
  These cover authentication and authorisation, account isolation, transaction integrity, duplicate transactions and race conditions, and ledger consistency.
- API security: `tests/integration/api-probe.mjs`, run against a local server on a throwaway database. Every private collection under `/api/*` and every protected `/banking/*` action must give its exact anonymous response (refusal, or an empty data-free response for the read routes). Public by design, and so excluded: `media` (site images) and `leaders` (published leadership profiles). Any new public collection must be documented here.

New financial behaviour needs a new check in `tests/integration/security.run.ts`.

## General ledger

- Every balance change goes through `post()` in `src/lib/ledger.ts`, which writes a balanced double-entry journal in the same database transaction (`src/lib/gl.ts`). Never change a balance any other way.
- A new posting type must name its contra general ledger account and get a test that its journal balances and lands on the right accounts.
- Journals and the chart of accounts are immutable. Corrections are new journals.
- Any schema migration must pass the cut-over check: build a database with the base branch, upgrade it, then run `tests/integration/gl-cutover.run.ts` (CI job "Migration and ledger cut-over on existing data").
- Finance staff view the trial balance and reconciliation at `/staff/reports/ledger`. A failing reconciliation is an incident.
- Release prerequisites for the general ledger:
  - `DATABASE_URL` must be a local SQLite file (`file:...`) on a persistent volume. Remote libSQL is not supported for money services: postings refuse (503) there.
  - Release sequence for the cut-over:
    1. Stop new payouts while money services stay on: set every ATM to offline or maintenance, and stop releasing withdrawals, bill payments, cash codes and loan payouts.
    2. Drain with money services still on, because recoveries are postings too: resolve every ATM transaction marked "authorized" or "unconfirmed" (cash paid, or cash not paid, which returns the money), and every loan that was paid out but is still "approved".
    3. Check the queues are empty, then switch money services off (remove `BANKING_LIVE`) and deploy.
    4. After the first start, open `/staff/reports/ledger` and confirm every check passes, including "General ledger cut-over committed" and "Chart of accounts complete". Then switch money services back on (`BANKING_LIVE=true`) and bring ATMs and payouts back.
  - Never complete a stranded loan by running its payout again on the old release. After the upgrade, a payout and its loan status commit together. A stranded loan from before is completed without a second credit (only its receivable is booked); a payout that was reversed cannot be completed, and the loan is then declined with a new note. A full reversal of a posting (an Adjustment of kind reversal with the posting's reference) mirrors its journal, so cash, loans receivable and unearned interest are all unwound.

## Deployment rules

- Never deploy when a critical security check fails.
- Never use production customer data in testing. Use the seed scripts and throwaway databases.
- Never expose API keys or secrets in code, logs, chat, issues or pull requests.
- Never disable, skip or weaken a security check to make a build pass.
- A production deployment (merging to `main`) needs explicit approval from the project owner.

## Reporting

After each development task, report:

1. Files modified.
2. Tests executed.
3. Security scans completed.
4. Vulnerabilities discovered.
5. Outstanding security risks.
6. Whether deployment is permitted by the configured checks.

Automated scans are not a security certification. Never claim one.
