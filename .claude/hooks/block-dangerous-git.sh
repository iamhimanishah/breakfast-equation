#!/bin/bash
# Git guardrails for Claude Code (PreToolUse hook on Bash).
# Adapted from mattpocock/skills (git-guardrails-claude-code), MIT.
#
# - Blocks (exit 2) common forms of destructive git commands: force push,
#   reset --hard, clean -f, branch -D, checkout/restore of the whole tree.
# - Asks for approval (permissionDecision "ask") for any git push and for
#   gh pr create / gh pr merge, however the command is spelled
#   (git -C dir push, env git push, /usr/bin/git push, ...).
# - Fails closed: if jq is missing or the input can't be parsed, it blocks.
#
# No regex guard is complete (for example, commands built from variables
# inside bash -c). This catches common forms; review still matters.

command -v jq >/dev/null || { echo "BLOCKED: jq is required by .claude/hooks/block-dangerous-git.sh" >&2; exit 2; }
COMMAND=$(jq -r '.tool_input.command // empty') || { echo "BLOCKED: could not parse hook input" >&2; exit 2; }

S='[[:space:]]'
DANGEROUS_PATTERNS=(
  "git$S(.*$S)?push$S(.*$S)?(-[a-zA-Z]*f|--force|\+[^[:space:]])"
  "git$S(.*$S)?reset$S(.*$S)?--hard"
  "git$S(.*$S)?clean$S(.*$S)?(-[a-zA-Z]*f|--force)"
  "git$S(.*$S)?branch$S(.*$S)?(-[a-zA-Z]*D|--delete$S(.*$S)?--force|--force$S(.*$S)?--delete|-d$S(.*$S)?-f($S|$))"
  "git$S(.*$S)?(checkout|restore)$S(.*$S)?\.($S|$)"
)

for pattern in "${DANGEROUS_PATTERNS[@]}"; do
  if grep -qE -- "$pattern" <<<"$COMMAND"; then
    echo "BLOCKED: '$COMMAND' matches dangerous pattern '$pattern'. The user has prevented you from doing this." >&2
    exit 2
  fi
done

ASK_PATTERNS=(
  "git$S(.*$S)?push($S|$)"
  "gh$S+pr$S+(create|merge)($S|$)"
)

for pattern in "${ASK_PATTERNS[@]}"; do
  if grep -qE -- "$pattern" <<<"$COMMAND"; then
    jq -n --arg reason "Pushing or opening/merging a PR needs Himani's approval (CLAUDE.md)." \
      '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $reason}}'
    exit 0
  fi
done

exit 0
