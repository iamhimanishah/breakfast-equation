#!/bin/bash
# Git guardrails for Claude Code (PreToolUse hook on Bash).
# Adapted from mattpocock/skills (git-guardrails-claude-code), MIT.
#
# - Blocks (exit 2) common forms of commands that destroy work: force push
#   (including --mirror and +refspec), reset --hard, clean -f, force branch
#   delete, checkout/restore of the whole tree, checkout -f, switch
#   --discard-changes, stash clear.
# - Asks for approval (permissionDecision "ask") for any git push, and for
#   opening or merging a PR, through `gh pr` or the REST API (`gh api ...pulls`).
# - Fails closed: if jq is missing or the input can't be parsed, it blocks.
#
# How it reads a command: quotes, backslashes, parentheses, backticks and `$`
# are removed, then the command is split into segments at && || ; | & and
# newlines. Each segment is checked on its own, and a pattern only fires when
# the git subcommand itself is push, reset, ... (after global options such as
# -C dir, -c k=v, --git-dir dir or -P). A path with spaces, quoted or
# backslash-escaped, counts as one word, and backslash line continuations are joined first. So
# `git commit -m "reset --hard"` is not blocked, `git -C "my dir" push -f` is,
# and `sh -c 'git push'` still asks.
#
# No regex guard is complete (git aliases, commands built from variables).
# This catches common forms; review still matters.

command -v jq >/dev/null || { echo "BLOCKED: jq is required by .claude/hooks/block-dangerous-git.sh" >&2; exit 2; }
COMMAND=$(jq -r '.tool_input.command // empty') || { echo "BLOCKED: could not parse hook input" >&2; exit 2; }
# Join backslash line continuations so one command isn't split in two.
COMMAND=${COMMAND//$'\\\n'/ }

S='[[:space:]]'
# "git" (possibly /usr/bin/git), then global options, then the subcommand.
G="(^|[[:space:]/])git$S+((-C|-c|--git-dir|--work-tree|--namespace)$S+[^[:space:]]+$S+|--[a-zA-Z-]+(=[^[:space:]]+)?$S+|-[pP]$S+)*"
GH="(^|[[:space:]/])gh$S(.*$S)?"

DANGEROUS_PATTERNS=(
  "${G}push$S(.*$S)?(-[a-zA-Z]*f|--force|--mirror|\+[^[:space:]])"
  "${G}reset$S(.*$S)?--hard"
  "${G}clean$S(.*$S)?(-[a-zA-Z]*f|--force)"
  "${G}branch$S(.*$S)?(-[a-zA-Z]*D|-[a-zA-Z]*(df|fd)|--delete$S(.*$S)?--force|--force$S(.*$S)?--delete|-d$S(.*$S)?-f($S|$))"
  "${G}(checkout|restore)$S(.*$S)?\./?($S|$)"
  "${G}(checkout|switch)$S(.*$S)?(-f|--force|--discard-changes)($S|$)"
  "${G}stash$S+clear($S|$)"
)

ASK_PATTERNS=(
  "${G}push($S|$)"
  "${GH}pr$S+(create|merge)($S|$)"
)

ask() {
  jq -n --arg reason "Pushing, or opening or merging a PR, needs Himani's approval (CLAUDE.md)." \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $reason}}'
  exit 0
}

# Second view of the command: whitespace inside quotes, or escaped with a
# backslash, becomes _, so a path like -C "my dir" or -C my\ dir stays one word.
# Both views are checked; the second can only join words, so it adds no false
# blocks.
JOINED=$(awk -v sq="'" '{o=""; q=""; for (i = 1; i <= length($0); i++) { c = substr($0, i, 1)
  if (c == "\\" && q != sq && i < length($0)) { i++; c = substr($0, i, 1); if (c ~ /[[:space:]]/) c = "_"; c = "\\" c }
  else if (q == "" && (c == "\"" || c == sq)) q = c; else if (c == q) q = ""; else if (q != "" && c ~ /[[:space:]]/) c = "_"
  o = o c } print o }' <<<"$COMMAND")
SEGMENTS=$(printf '%s\n%s\n' "$COMMAND" "$JOINED" | tr -d "'\"\\\\()\`\$" | sed -E 's/(&&|\|\||[;|&])/\n/g')

# grep matches line by line, so each pattern runs once over all segments.
for pattern in "${DANGEROUS_PATTERNS[@]}"; do
  if grep -qE -- "$pattern" <<<"$SEGMENTS"; then
    echo "BLOCKED: '$COMMAND' matches dangerous pattern '$pattern'. The user has prevented you from doing this." >&2
    exit 2
  fi
done

for pattern in "${ASK_PATTERNS[@]}"; do
  grep -qE -- "$pattern" <<<"$SEGMENTS" && ask
done

# REST equivalents: create is POST .../pulls, merge is PUT .../pulls/N/merge.
# The pipe keeps both conditions on the same segment.
grep -E -- "${GH}api$S.*pulls" <<<"$SEGMENTS" |
  grep -qE -- "$S(-X[A-Za-z]*|--method|-f|-F|--field|--raw-field|--input)($S|=|$)" && ask

exit 0
