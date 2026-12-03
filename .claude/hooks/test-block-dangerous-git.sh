#!/bin/bash
# Tests for block-dangerous-git.sh. Run: bash .claude/hooks/test-block-dangerous-git.sh
HOOK="$(dirname "$0")/block-dangerous-git.sh"
fail=0

run() { jq -n --arg c "$1" '{tool_input: {command: $c}}' | bash "$HOOK" 2>/dev/null; echo "exit=$?"; }

expect_block() {
  local out; out=$(run "$1")
  [[ "$out" == *"exit=2"* ]] || { echo "FAIL (not blocked): $1"; fail=1; }
}
expect_ask() {
  local out; out=$(run "$1")
  [[ "$out" == *'"permissionDecision": "ask"'* && "$out" == *"exit=0"* ]] || { echo "FAIL (no ask): $1"; fail=1; }
}
expect_allow() {
  local out; out=$(run "$1")
  [[ "$out" == "exit=0" ]] || { echo "FAIL (not allowed): $1 -> $out"; fail=1; }
}

# Destructive: blocked
for c in \
  "git push --force" "git push -f" "git push origin main -f" "git push -fu origin main" \
  "git push -uf origin main" "git push origin +main" "git -C . push origin +main" \
  "git push --force-with-lease" "git reset --hard" "git reset HEAD~1 --hard" \
  "git reset  --hard" "git clean -f" "git clean -fd" "git clean -df" "git clean -xdf" \
  "git clean -d -f" "git clean --force" "git branch -D foo" "git branch --delete --force foo" \
  "git branch --force --delete foo" "git branch -d -f foo" "git checkout ." "git checkout -- ." \
  "git restore ." "git restore -- ." "cd x && git reset --hard" "env git push -f"; do
  expect_block "$c"
done

# Push and PR create/merge: ask, however spelled
for c in \
  "git push" "git push -u origin feat" "git push origin feat-f" "git push --follow-tags" \
  "git -C /tmp/repo push" "git -c push.negotiate=true push -u origin x" "env git push" \
  "/usr/bin/git push" "gh pr create --fill" "gh pr merge 3" "gh  pr  create"; do
  expect_ask "$c"
done

# Safe: allowed
for c in \
  "git status" "git checkout .github/x" "git checkout -- src/" "git branch -d feat-fix" \
  "git clean -n" "git reset --soft HEAD~1" "git log --oneline" "gh pr view 3" \
  "gh api repos/x/y/pulls" "npm run build" "echo pushing" "git fetch origin"; do
  expect_allow "$c"
done

# Fails closed on bad input
out=$(echo 'not json' | bash "$HOOK" 2>/dev/null; echo "exit=$?")
[[ "$out" == *"exit=2"* ]] || { echo "FAIL: bad JSON not blocked"; fail=1; }

if [[ $fail -eq 0 ]]; then echo "All hook tests passed"; else exit 1; fi
