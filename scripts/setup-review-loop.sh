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
# A failed listing must not look like "no secrets": that would skip removing an old credential.
secrets=$(gh secret list --repo "$REPO" --json name --jq '.[].name') || fail "Could not list the Actions secrets of $REPO. Nothing changed; check your access and run this script again."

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
  # Exactly one credential: an old one left beside it could be picked instead (an API key takes precedence).
  other=$([[ "$name" == CLAUDE_CODE_OAUTH_TOKEN ]] && echo ANTHROPIC_API_KEY || echo CLAUDE_CODE_OAUTH_TOKEN)
  if grep -qx "$other" <<< "$secrets"; then
    gh secret delete "$other" --repo "$REPO" > /dev/null
    ok "Removed the previous $other secret, so only $name is used. Revoke the old credential too (claude.ai or platform.claude.com)."
  fi
elif [[ "$existing" == *" "* ]]; then
  # Both kinds are set. ANTHROPIC_API_KEY takes precedence, so an old key would silently win.
  echo "  Both CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are set; ANTHROPIC_API_KEY is the one used."
  read -r -p "  Keep which? 1) CLAUDE_CODE_OAUTH_TOKEN  2) ANTHROPIC_API_KEY: " keep
  case "$keep" in 1) drop=ANTHROPIC_API_KEY ;; 2) drop=CLAUDE_CODE_OAUTH_TOKEN ;; *) fail "Choose 1 or 2." ;; esac
  gh secret delete "$drop" --repo "$REPO" > /dev/null
  ok "Removed $drop, so exactly one credential is used. Revoke it too if it is no longer needed."
fi

bold "Step 4 of 6: allow the merge workflow to merge"
perm=$(gh api "repos/$REPO/actions/permissions/workflow" --jq '.default_workflow_permissions' 2>/dev/null || echo unknown)
echo "  The workflows ask for exactly the permissions they need in their own files; no repository-wide change is needed."
ok "Default workflow token permission: $perm (left as it is)"

bold "Step 5 of 6: protect main (second lock: nothing reaches production around the gates)"
# Only a confirmed "not protected" answer counts as no protection: any other failed read stops here, so existing
# checks and approvals are never overwritten by mistake.
errfile=$(mktemp); payload=''
trap 'rm -f "$errfile" ${payload:+"$payload"}' EXIT
if current=$(gh api "repos/$REPO/branches/main/protection" 2> "$errfile"); then
  :
elif grep -q 'Branch not protected' "$errfile"; then
  current='{}'
else
  fail "Could not read the current protection of main. Nothing changed; check your admin access and run this script again."
fi
current_reviews=$(jq -r '.required_pull_request_reviews.required_approving_review_count // 0' <<< "$current")
current_checks=$(jq -r '[(.required_status_checks.checks // [])[].context, (.required_status_checks.contexts // [])[]] | unique | .[]' <<< "$current")
if [[ "$current" != '{}' ]]; then ok "main already has protection (required approvals: $current_reviews). Its existing required checks and settings are kept."; fi
all_checks=$(printf '%s\n' "${REQUIRED_CHECKS[@]}" "$current_checks" | sed '/^$/d' | sort -u)
echo "  The protection requires every change to come through a pull request, with these checks passing on the latest"
echo "  commit and the branch up to date with main:"
while IFS= read -r c; do printf '    - %s\n' "$c"; done <<< "$all_checks"
echo "  No force-pushes or deletion of main. Admins can still merge in an emergency (unless already enforced for admins)."
echo
echo "  Required approvals: 1 is recommended, so nobody with write access can merge without an approval. The automatic"
echo "  merge relies on CodeRabbit's approval counting. If GitHub does not count it on this repository, automatic merges"
echo "  wait instead (the auto-merge log then shows 'blocked'): approve yourself, or run this script again and choose 0."
read -r -p "  Required approvals, 0 or 1, or Enter to keep the current $current_reviews [recommended: 1]: " reviews
reviews=${reviews:-$current_reviews}
[[ "$reviews" =~ ^[01]$ || "$reviews" == "$current_reviews" ]] || fail "Enter 0, 1, or press Enter to keep $current_reviews."
if (( reviews < current_reviews )); then ask "Lower required approvals from $current_reviews to $reviews?" || fail "Nothing changed."; fi
protected=false
if ask "Apply this protection to main (required approvals: $reviews)?"; then
  payload=$(mktemp)
  CHECKS="$all_checks" REVIEWS="$reviews" CURRENT="$current" python3 - > "$payload" <<'PY'
import json, os
cur = json.loads(os.environ["CURRENT"])
enabled = lambda k: bool((cur.get(k) or {}).get("enabled", False))
reviews = cur.get("required_pull_request_reviews") or {}
# Existing required checks keep their provider binding (app_id); the loop's checks are added without one.
existing = {}
for c in (cur.get("required_status_checks") or {}).get("checks") or []:
  existing[c["context"]] = c.get("app_id")
checks = []
for ctx in os.environ["CHECKS"].splitlines():
  if not ctx: continue
  app = existing.get(ctx)
  checks.append({"context": ctx, "app_id": app} if app is not None else {"context": ctx})
# Existing push restrictions (organisation repositories) are kept, not cleared.
r = cur.get("restrictions")
restrictions = None if not r else {
  "users": [u["login"] for u in r.get("users") or []],
  "teams": [t["slug"] for t in r.get("teams") or []],
  "apps": [a["slug"] for a in r.get("apps") or []],
}
def names(d):
  return None if not d else {
    "users": [u["login"] for u in d.get("users") or []],
    "teams": [t["slug"] for t in d.get("teams") or []],
    "apps": [a["slug"] for a in d.get("apps") or []],
  }
review_rules = {
  "required_approving_review_count": int(os.environ["REVIEWS"]),
  "dismiss_stale_reviews": True,
  "require_code_owner_reviews": bool(reviews.get("require_code_owner_reviews", False)),
  "require_last_push_approval": bool(reviews.get("require_last_push_approval", False)),
}
for key in ("dismissal_restrictions", "bypass_pull_request_allowances"):
  if names(reviews.get(key)): review_rules[key] = names(reviews.get(key))
print(json.dumps({
  "required_status_checks": {"strict": True, "checks": checks},
  # Keep anything stricter that is already set.
  "enforce_admins": enabled("enforce_admins"),
  "required_pull_request_reviews": review_rules,
  "restrictions": restrictions,
  "lock_branch": enabled("lock_branch"),
  "block_creations": enabled("block_creations"),
  "allow_fork_syncing": enabled("allow_fork_syncing"),
  "required_linear_history": enabled("required_linear_history"),
  "required_conversation_resolution": enabled("required_conversation_resolution"),
  "allow_force_pushes": False,
  "allow_deletions": False,
}))
PY
  gh api -X PUT "repos/$REPO/branches/main/protection" --input "$payload" > /dev/null
  effective=$(gh api "repos/$REPO/branches/main/protection")
  ok "main is protected. Effective: approvals $(jq -r '.required_pull_request_reviews.required_approving_review_count // 0' <<< "$effective"), up to date with main $(jq -r '.required_status_checks.strict' <<< "$effective"), checks: $(jq -r '[.required_status_checks.checks[].context] | join(", ")' <<< "$effective")"
  protected=true
else
  todo "Skipped. This run does not switch automatic merging on; run this script again at any time."
fi

bold "Step 6 of 6: check CodeRabbit"
echo "  In the CodeRabbit dashboard for $REPO, keep 'Request changes workflow' on (it is also set in .coderabbit.yaml):"
echo "  CodeRabbit then approves a pull request once its findings are resolved, and that approval is what the merge waits for."
if ask "Is 'Request changes workflow' on in CodeRabbit?"; then ok "CodeRabbit approves when its findings are resolved"; else todo "Turn it on at https://app.coderabbit.ai"; fi

bold "Switch on automatic merging"
if [[ "$protected" == true ]]; then
  gh variable set AUTO_MERGE_ENABLED --repo "$REPO" --body true > /dev/null
  ok "Automatic merging is on (repository variable AUTO_MERGE_ENABLED=true). Set it to false to switch it off at any time."
else
  # Only a confirmed missing variable counts as unset; any other failed read stops, so "off" is never reported wrongly.
  if stored=$(gh variable get AUTO_MERGE_ENABLED --repo "$REPO" 2> "$errfile"); then
    :
  elif grep -qiE 'not found|404' "$errfile"; then
    stored="unset"
  else
    fail "Could not read AUTO_MERGE_ENABLED, so its state is unknown. Check it under Settings > Secrets and variables > Actions > Variables."
  fi
  if [[ "$stored" == true ]]; then
    todo "Automatic merging is still ON from an earlier setup (AUTO_MERGE_ENABLED=true); its other gates still apply."
    if ask "Switch automatic merging off?"; then
      gh variable set AUTO_MERGE_ENABLED --repo "$REPO" --body false > /dev/null
      ok "Automatic merging is off (AUTO_MERGE_ENABLED=false)."
    fi
  else
    todo "Automatic merging is off (AUTO_MERGE_ENABLED=$stored): it is switched on only after main is protected."
  fi
  exit 0
fi

bold "Done"
echo "  From now on: Claude opens a pull request, CodeRabbit reviews, Claude fixes and pushes, CodeRabbit reviews again,"
echo "  and the pull request merges into main once CodeRabbit approves the latest commit and every check passes."
echo "  Labels: needs-human (loop stopped, you decide), no-auto-merge (you merge), no-auto-fix (no automatic fixes)."
echo "  The merge check runs after every check and every 15 minutes; its log is under Actions > Auto-merge."
