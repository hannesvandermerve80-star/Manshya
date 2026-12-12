# Automated review loop

Claude builds, CodeRabbit reviews, Claude fixes, CodeRabbit reviews again, and the pull request merges into `main`
(production) only when every gate passes. The rules are in `CLAUDE.md` under Deployment rules.

```
Claude opens a PR ──▶ CodeRabbit reviews ──▶ changes requested? ──yes──▶ Claude verifies, fixes, tests, pushes ─┐
                              ▲                    │ no (approved)                                              │
                              └────────────────────┼────────────────────────────────────────────────────────────┘
                                                   ▼
                     all required checks green on that same commit? ──▶ auto-merge to main (deploys)
```

## One-time setup (repository admin)

Run the guided script in your own terminal, signed in to the GitHub CLI (`gh auth login`) as an admin of the repository:

```bash
bash scripts/setup-review-loop.sh
```

It checks each step, skips what is already done, and asks before changing anything:

| Step | What it does | Why |
|---|---|---|
| 0 | Checks you are signed in to GitHub with admin rights | The steps below need admin |
| 1 | Checks the two workflows are on `main` | Pull request #8 adds them; merge it yourself first (it changes the pipeline, so it never merges itself) |
| 2 | Asks you to install the [Claude GitHub App](https://github.com/apps/claude/installations/new) on the repository | Claude needs it to read reviews and push fixes |
| 3 | Saves your Claude credential as an encrypted Actions secret: `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`, uses your Claude subscription) or `ANTHROPIC_API_KEY` (from platform.claude.com) | The fix workflow runs Claude with it. You type it into your terminal only; it is never shown, logged or saved to a file |
| 4 | Confirms workflow token permissions need no change | Each workflow declares exactly what it needs |
| 5 | Protects `main`: pull requests only, the six required checks on the latest commit, branch up to date, no force-push or deletion; asks whether to require 1 approval (recommended) and keeps any stricter existing setting; shows the effective result | A second lock, so nothing reaches production around the gates |
| 6 | Asks you to confirm CodeRabbit's "Request changes workflow" is on | CodeRabbit's approval is what the merge waits for |
| Last | Switches automatic merging on (repository variable `AUTO_MERGE_ENABLED=true`), only if `main` was protected | Nothing merges automatically before the second lock is in place |

The script makes sure exactly one Claude credential is set: when you replace it, it removes the other kind; when both
are already set, it asks which to keep. If it cannot list the secrets, it stops without changing anything (you can also
check under Settings → Secrets and variables → Actions → Secrets). Revoke a removed credential too.

Step 5 keeps the checks and stricter settings `main` already has: existing required checks keep the app they are bound to, and push restrictions, dismissal restrictions and bypass allowances stay as they are. If it cannot read the current protection (other than
GitHub saying `main` is not protected), it stops without changing anything. Required approvals: press Enter to keep the
current number, or choose 0 or 1; a reduction is confirmed first. If you decline protection while automatic merging
is already on from an earlier run, the script says so and offers to switch it off. To switch automatic merging off at any time: set `AUTO_MERGE_ENABLED` to `false`
(Settings → Secrets and variables → Actions → Variables).

The merge check runs after every check and every Tests or Security scans run, and every 15 minutes. Its log (Actions →
Auto-merge) lists, per pull request, every gate that is not yet met. It cannot be started by hand on purpose: a manual
start can pick another branch, which would run that branch's version of the workflow.

## Day to day

| You want to… | Do this |
|---|---|
| Keep a pull request for your own merge | Add the label `no-auto-merge` |
| Stop Claude's automatic fixes on a pull request | Add the label `no-auto-fix` |
| Take over after the loop stopped (5 fix rounds) | The pull request has `needs-human`; read the open findings, then fix or merge yourself and remove the label to restart |
| Ask CodeRabbit to look again | Comment `@coderabbitai review` (new changes) or `@coderabbitai full review` (everything) |

## Gates (all must hold on the pull request's latest commit)

- Into `main`, from a branch in this repository, not a draft, no `no-auto-merge` or `needs-human` label.
- CodeRabbit **approved this exact commit**, and no one else's latest review requests changes.
- Passed: Unit and banking security tests, Migration and ledger cut-over on existing data, Semgrep, CodeQL, Trivy,
  CodeRabbit. A skipped or paused check does not count; no other check may have failed.
- The pull request does not change `.github/`, `.coderabbit.yaml`, `CLAUDE.md`, `AGENTS.md`, `package.json` or
  `pnpm-lock.yaml`, at either end of a rename.
- It does not reduce the number of tests: checks in `tests/integration/security.run.ts` and `api-probe.mjs`, and unit
  tests, compared with `main`. A small JavaScript lexer ignores comments and the contents of strings, nested template
  literals and regular expressions (test titles, fixtures, patterns); a file it cannot fully read holds the merge.
  Skip markers are also counted a second, plain way (comments removed, strings kept) and the merge holds if either count
  grows, so an ordinary mistake in the lexer holds a merge for you (for example a new test title containing `skip:`).
  These counts are a static tripwire against accidental weakening, for example by the automated fixer; source written
  deliberately to confuse them can get past them. The firm guard for unit tests is at run time: the Tests workflow fails
  when any unit test or suite (`describe`) is skipped or marked todo; the number of
  `skip` / `todo` / `only` markers may not grow, and if a count cannot be read it does not merge. This is a static count of the source, a guard rather than
  proof: CI's test run and CodeRabbit's review are what judge whether the tests still test the right thing.
- GitHub reports it mergeable and up to date with `main`. A branch that is behind is reported in the merge log, not
  updated automatically (an update made with the workflow's own token would not start the required tests): merge
  `main` into the branch, and it goes through review and checks again.
- Labels and reviews are read again immediately before the merge, so a late `no-auto-merge` label or a new request
  for changes still stops it.

The fixer re-reads the pull request before it starts and works on the exact commit CodeRabbit reviewed; if the branch
moved on, it stands down (CodeRabbit reviews the newer commit), and its push is an ordinary fast-forward that fails if
the branch moved meanwhile.

After each automatic merge, the workflow starts Tests and Security scans on `main` (a merge made with the workflow's
own token does not trigger them by itself).

## Known limits

- The fixer runs code from the pull request's branch with a write token and the Claude credential. Only branches in
  this repository qualify, so only people who already have write access can create one; still, keep collaborators to
  people you trust.
- A pull request that changes `claude-fix.yml` itself cannot use its own version: the Claude action skips when the
  workflow differs from the one on `main` (seen on this pull request's own runs).
- The fixer re-reads the pull request before it starts and again immediately before it pushes. A `no-auto-fix` label
  added after that last re-read cannot stop the push; remove the fix commit or close the pull request if needed.
- A stop label added in the instant between the final re-read and the merge call cannot be caught; GitHub has no
  label condition at merge time.
- With 1 required approval, if GitHub does not count CodeRabbit's approval on this repository, automatic merges wait
  (the merge log shows `blocked`). Approve yourself, or set required approvals to 0 by running the setup again.

Automated review and scans are not a security certification.
