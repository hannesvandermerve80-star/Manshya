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
| 5 | Protects `main`: pull requests only, the six required checks on the latest commit, branch up to date, no force-push or deletion | A second lock, so nothing reaches production around the gates |
| 6 | Asks you to confirm CodeRabbit's "Request changes workflow" is on | CodeRabbit's approval is what the merge waits for |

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
- The pull request does not change `.github/`, `.coderabbit.yaml`, `CLAUDE.md` or `AGENTS.md`.
- GitHub reports it mergeable; a branch behind `main` is updated first and goes through review and checks again.

Automated review and scans are not a security certification.
