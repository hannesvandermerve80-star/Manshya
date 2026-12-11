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
