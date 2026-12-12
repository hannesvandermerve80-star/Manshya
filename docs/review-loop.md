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

When you replace the Claude credential, the script removes the other kind of credential so exactly one is used; revoke
the old one too. Step 5 keeps any checks and stricter settings `main` already has, and lets you choose 0 or 1 required
approvals (confirming any reduction). To switch automatic merging off at any time: set `AUTO_MERGE_ENABLED` to `false`
(Settings → Secrets and variables → Actions → Variables).

To check whether a pull request is ready to merge at any time: `gh workflow run auto-merge.yml`. Its log lists, per
pull request, every gate that is not yet met.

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
- It does not reduce the number of active tests: checks in `tests/integration/security.run.ts` and `api-probe.mjs`,
  and unit tests, compared with `main` (commented-out tests do not count; if a count cannot be read, it does not merge).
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
- A stop label added in the instant between the final re-read and the merge call cannot be caught; GitHub has no
  label condition at merge time.
- With 1 required approval, if GitHub does not count CodeRabbit's approval on this repository, automatic merges wait
  (the merge log shows `blocked`). Approve yourself, or set required approvals to 0 by running the setup again.

Automated review and scans are not a security certification.
