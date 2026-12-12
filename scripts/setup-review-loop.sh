#!/usr/bin/env bash
# One-time setup of the automated review loop (Claude fixes CodeRabbit findings; merge to main when every gate passes).
# Run it yourself, in your own terminal, signed in to GitHub CLI as a repository ADMIN:
#
#   bash scripts/setup-review-loop.sh
#
# It walks through each step, checks what is already done, and changes nothing without asking.
# Your Claude credential is typed into this terminal only and sent straight to GitHub as an encrypted Actions secret:
# it is never printed, logged or written to a file. Never paste it into a chat, an issue or code.
set -euo pipefail

REPO="${REPO:-hannesvandermerve80-star/Manshya}"
REQUIRED_CHECKS=('Unit and banking security tests' 'Migration and ledger cut-over on existing data' 'Semgrep' 'CodeQL' 'Trivy' 'CodeRabbit')

bold() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
todo() { printf '  \033[33m•\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }
ask() { local reply; read -r -p "  $1 [y/N] " reply; [[ "$reply" =~ ^[Yy]$ ]]; }

bold "Step 0 of 6: check your access"
command -v gh > /dev/null || fail "GitHub CLI (gh) is not installed: https://cli.github.com"
command -v jq > /dev/null || fail "jq is not installed: https://jqlang.org/download/"
command -v python3 > /dev/null || fail "python3 is not installed."
gh auth status > /dev/null 2>&1 || fail "Sign in first: gh auth login"
admin=$(gh api "repos/$REPO" --jq '.permissions.admin' 2>/dev/null || echo false)
[[ "$admin" == "true" ]] || fail "You need admin rights on $REPO for these steps. Ask the repository owner to run this script."
ok "Signed in to GitHub with admin rights on $REPO"

bold "Step 1 of 6: the pipeline is on main"
for wf in claude-fix.yml auto-merge.yml; do
  if gh api "repos/$REPO/contents/.github/workflows/$wf?ref=main" > /dev/null 2>&1; then ok "$wf is on main"
  else todo "$wf is not on main yet: review and merge pull request #8 first (it changes the pipeline, so it never merges itself), then run this script again"; exit 0; fi
done

bold "Step 2 of 6: install the Claude GitHub App"
echo "  Claude needs the app to read reviews and push fixes to pull request branches."
echo "  Open https://github.com/apps/claude/installations/new , choose the account that owns $REPO,"
echo "  select 'Only select repositories' > $(basename "$REPO"), and install."
if ask "Is the Claude GitHub App installed on $REPO?"; then ok "Claude GitHub App installed"; else todo "Install it, then run this script again"; exit 0; fi

bold "Step 3 of 6: give the workflow a Claude credential (encrypted Actions secret)"
secrets=$(gh secret list --repo "$REPO" --json name --jq '.[].name' 2>/dev/null || true)
existing=$(grep -xE 'CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY' <<< "$secrets" | paste -sd ' ' - || true)
set_secret=true
if [[ -n "$existing" ]]; then
  ok "A Claude credential is already set ($existing)"
  ask "Replace it with a new one?" || set_secret=false
fi
if [[ "$set_secret" == true ]]; then
  echo "  Choose one:"
  echo "    1) CLAUDE_CODE_OAUTH_TOKEN: uses your Claude subscription. Make one now with:  claude setup-token"
  echo "    2) ANTHROPIC_API_KEY: an API key from https://platform.claude.com (billed per use)"
  read -r -p "  1 or 2: " choice
  case "$choice" in 1) name=CLAUDE_CODE_OAUTH_TOKEN ;; 2) name=ANTHROPIC_API_KEY ;; *) fail "Choose 1 or 2." ;; esac
  read -r -s -p "  Paste the $name here (it will not be shown): " value; echo
  [[ ${#value} -ge 20 ]] || fail "That does not look like a full credential."
  # No --body: gh then reads the secret from standard input, so it never appears on a command line.
  printf '%s' "$value" | gh secret set "$name" --repo "$REPO" > /dev/null
  unset value
  ok "$name saved as an encrypted Actions secret"
fi

bold "Step 4 of 6: allow the merge workflow to merge"
perm=$(gh api "repos/$REPO/actions/permissions/workflow" --jq '.default_workflow_permissions' 2>/dev/null || echo unknown)
echo "  The workflows ask for exactly the permissions they need in their own files; no repository-wide change is needed."
ok "Default workflow token permission: $perm (left as it is)"

bold "Step 5 of 6: protect main (second lock: nothing reaches production around the gates)"
current=$(gh api "repos/$REPO/branches/main/protection" 2>/dev/null || true)
current_reviews=0
if [[ -n "$current" ]]; then
  current_reviews=$(jq -r '.required_pull_request_reviews.required_approving_review_count // 0' <<< "$current" 2>/dev/null || echo 0)
  ok "main already has protection (required approvals: $current_reviews). Stricter existing settings are kept."
fi
echo "  The protection requires every change to come through a pull request, with these checks passing on the latest"
echo "  commit and the branch up to date with main:"
printf '    - %s\n' "${REQUIRED_CHECKS[@]}"
echo "  No force-pushes or deletion of main. Admins can still merge in an emergency (enforce_admins off)."
echo
echo "  Required approvals: 1 is recommended, so nobody with write access can merge without an approval. The automatic"
echo "  merge relies on CodeRabbit's approval counting. If GitHub does not count it on this repository, automatic merges"
echo "  wait instead (the auto-merge log then shows 'blocked'): approve yourself, or run this script again and choose 0."
reviews=$current_reviews
if ask "Require 1 approval for every merge into main?"; then (( reviews < 1 )) && reviews=1; fi
if ask "Apply this protection to main (required approvals: $reviews)?"; then
  payload=$(mktemp)
  trap 'rm -f "$payload"' EXIT
  CHECKS="$(printf '%s\n' "${REQUIRED_CHECKS[@]}")" REVIEWS="$reviews" python3 - > "$payload" <<'PY'
import json, os
checks = [{"context": c.strip()} for c in os.environ["CHECKS"].splitlines() if c.strip()]
print(json.dumps({
  "required_status_checks": {"strict": True, "checks": checks},
  "enforce_admins": False,
  "required_pull_request_reviews": {"required_approving_review_count": int(os.environ["REVIEWS"]), "dismiss_stale_reviews": True},
  "restrictions": None,
  "allow_force_pushes": False,
  "allow_deletions": False,
}))
PY
  gh api -X PUT "repos/$REPO/branches/main/protection" --input "$payload" > /dev/null
  effective=$(gh api "repos/$REPO/branches/main/protection")
  ok "main is protected. Effective: approvals $(jq -r '.required_pull_request_reviews.required_approving_review_count // 0' <<< "$effective"), up to date with main $(jq -r '.required_status_checks.strict' <<< "$effective"), checks: $(jq -r '[.required_status_checks.checks[].context] | join(", ")' <<< "$effective")"
else
  todo "Skipped. You can run this script again at any time."
fi

bold "Step 6 of 6: check CodeRabbit"
echo "  In the CodeRabbit dashboard for $REPO, keep 'Request changes workflow' on (it is also set in .coderabbit.yaml):"
echo "  CodeRabbit then approves a pull request once its findings are resolved, and that approval is what the merge waits for."
if ask "Is 'Request changes workflow' on in CodeRabbit?"; then ok "CodeRabbit approves when its findings are resolved"; else todo "Turn it on at https://app.coderabbit.ai"; fi

bold "Done"
echo "  From now on: Claude opens a pull request, CodeRabbit reviews, Claude fixes and pushes, CodeRabbit reviews again,"
echo "  and the pull request merges into main once CodeRabbit approves the latest commit and every check passes."
echo "  Labels: needs-human (loop stopped, you decide), no-auto-merge (you merge), no-auto-fix (no automatic fixes)."
echo "  To try it now, run the merge check by hand:  gh workflow run auto-merge.yml --repo $REPO"
