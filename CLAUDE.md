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
  - Release sequence for the cut-over.
    - Before deploying (old release, money services on):
      1. Stop new payouts. `PAYOUTS_PAUSED=true` enforces this only on releases that include it (this release onwards). For the first upgrade to this release the old release ignores it, so: set every ATM to maintenance, stop staff releasing withdrawals, bill payments, cash codes and loan payouts, and do not accept new deposits at the counter.
      2. Wait for requests already in progress to finish, then resolve every ATM transaction marked "authorized" or "unconfirmed": cash paid, or cash not paid (which returns the money). On the old release an ATM in maintenance cannot report its result: staff record the cash outcome on the ATM transaction.
      3. For each loan paid out but still "approved", establish the cash position only. Do not run the payout again and do not try to close the application: that is done after the upgrade.
      4. Switch money services off (remove `BANKING_LIVE`), wait until the old release has finished every request it accepted (stop it), and only then start the new release, which takes the opening-balance snapshot. Checking the queues alone is not enough: nothing may still be posting when the new release starts.
    - After the first start (new release):
      5. Open `/staff/reports/ledger` and confirm every check passes, including "General ledger cut-over committed" and "Chart of accounts complete".
      6. Switch money services back on (`BANKING_LIVE=true`) with payouts still paused, and resolve each stranded loan: complete it (only its receivable is booked, no second credit), or reverse the payout in full and then decline the loan with a new note.
      7. Re-check the ledger page, then remove `PAYOUTS_PAUSED`.
  - ATM cash: cassette notes are cash in ATMs (1020). They change only in the same database transaction as a ledger posting: a payout, deposit or reversal at the machine (the posting carries the notes), or an approved ATM cash event (load, unload, count; recorded by one operations user and approved by another, with the ATM in maintenance and, for an unload or count, its unconfirmed payouts settled; a count is bound to the ATM's cash revision, which goes up with every cassette change, and is refused if any cash moved since it was recorded; the decision commits in the same transaction as the cash). Machine payouts re-check that the ATM is in service inside the posting (deposits do not: the machine has already taken the notes, and a count recorded before a deposit becomes stale); payouts and cash codes write their ATM transaction in the same transaction; a deposit is credited first and its record follows, so a failed record never undoes the customer's credit. The machine's "cash not paid" refund commits with the ATM transaction's settlement, once per payout; a refund that committed without its settlement is completed later without a second credit. Only ledger writes store an ATM's cash; any other save drops it. A heartbeat decides from a fresh read, under the ledger lock, whether to bring a terminal online, and never ends maintenance. A posting to 1020 without matching notes is refused. Staff adjustments never move cassette notes: an ATM deposit or payout is corrected with an adjustment against suspense, and the physical cash is settled with an ATM cash count; only the machine's own settlement (cash not paid) returns notes. Until the ATM cash opening is on the ledger, no cassette can change (ATM cash services pause with 503). Rolling back the ATM cash migration is refused once ATM cash is on the ledger or while cash events exist: roll forward with a fix instead. Count differences go to 1960 for operations to investigate. On the first start of the ATM cash release, the notes already in cassettes are brought onto 1020 against migration suspense (1990) once (ATM-CASH-CUTOVER). After that start, put each ATM in maintenance and record a count event for it, so the ledger reflects the cash physically there.
  - Holds and cards: available balance is the balance minus active, unexpired holds. Every debit is checked against available balance inside `post()`; only a card capture may spend its own hold. Holds are written only by the ledger (`placeHold`, `releaseHold`, inside a ledger transaction). Card messages arrive at `/card-network/*` through the active adapter (`CARD_NETWORK`): authorise places a hold after the card's status, controls (online, contactless, international), daily limit (purchases counted by the day they were authorised, Lusaka time) and available funds are checked; capture posts the debit against card scheme settlement payable (2400) for up to the authorised amount, once, freeing any remainder; reverse releases the hold; refunds credit the customer against 2400 and can never exceed the capture. Every message is idempotent on its network reference, and a reused reference must match the original message. A card's processor token cannot be changed or shared once set (unique in the database; the first assignment is atomic). Card postings are never reversed by staff adjustment (use a card refund, or an adjustment against suspense). While `PAYOUTS_PAUSED` is set, new authorisations are declined; captures, reversals and refunds still complete. Cards are identified by the processor's token: never store a card number, CVV or PIN. The only adapter is the sandbox simulator (`mock`, HMAC-signed with `CARD_NETWORK_WEBHOOK_SECRET` over the timestamp, the operation and the body, bodies capped at 16 KB), refused in production; a real processor adapter is added only with a signed contract and credentials set as environment variables. Expired holds stop reserving funds and cannot be captured (`CARD_HOLD_DAYS`, default 7). Rolling back the card migration is refused while holds or card transactions exist.
  - Reversals: a loan payout can only be reversed in full, once, on the account it was paid into. A full reversal of a posting (an Adjustment of kind reversal quoting the posting's reference) mirrors its journal, so cash, loans receivable and unearned interest are all unwound. A posting from before the cut-over has no journal to mirror: its reversal goes to suspense (1900), the original accounts are not unwound, and operations must clear the suspense entry.

## Deployment rules

- Never deploy when a critical security check fails.
- Never use production customer data in testing. Use the seed scripts and throwaway databases.
- Never expose API keys or secrets in code, logs, chat, issues or pull requests.
- Never disable, skip or weaken a security check to make a build pass.
- A production deployment (merging to `main`) needs explicit approval from the project owner. The owner has given a standing approval (12 December 2026) for the automated review loop, within its gates only:
  1. Claude builds on a branch and opens a pull request into `main`.
  2. CodeRabbit reviews. When it requests changes, `.github/workflows/claude-fix.yml` runs Claude to verify each finding, fix the real ones, run the mandatory tests and push one fix commit (`Auto-fix-round: N`). CodeRabbit reviews again.
  3. After 5 fix rounds without approval the loop stops, labels the pull request `needs-human` and asks the owner.
  4. `.github/workflows/auto-merge.yml` merges only when CodeRabbit has approved the exact latest commit, every required check (unit and banking security tests, migration and ledger cut-over, Semgrep, CodeQL, Trivy, CodeRabbit) passed on it, nobody else requests changes, the pull request does not reduce the number of tests, it is up to date with `main`, and it does not touch `.github/`, `.coderabbit.yaml`, `CLAUDE.md`, `AGENTS.md`, `package.json` or `pnpm-lock.yaml`, at either end of a rename (those always need the owner's own merge). Labels and reviews are read again immediately before the merge. Automatic merging is off until the repository variable `AUTO_MERGE_ENABLED` is `true` (set by `scripts/setup-review-loop.sh` only after `main` is protected); after each merge it starts Tests and Security scans on `main`.
  Label a pull request `no-auto-merge` to keep it for the owner, or `no-auto-fix` to stop Claude's fixes on it. The automated fixer never weakens tests or security checks, never pushes to `main`, never merges and never approves.

## Reporting

After each development task, report:

1. Files modified.
2. Tests executed.
3. Security scans completed.
4. Vulnerabilities discovered.
5. Outstanding security risks.
6. Whether deployment is permitted by the configured checks.

Automated scans are not a security certification. Never claim one.
