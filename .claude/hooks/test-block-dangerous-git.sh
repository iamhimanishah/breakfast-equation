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
  "git restore ." "git restore -- ." "cd x && git reset --hard" "env git push -f" \
  "git branch -df foo" "git branch -fd foo" "git push --mirror" "git checkout -- ./" \
  "'git' push -f" "\"git\" reset --hard" "git 'push' --force" "git reset '--hard'" \
  "git checkout -f main" "git switch --discard-changes main" "git stash clear" \
  "echo ok; git reset --hard" \
  "git -C \"dir with space\" push -f" "git -C 'a b' reset --hard" "git --git-dir x push --force" \
  "git -P push -f" "git --work-tree /x clean -fd" "git -C \"a b\" branch -D old" \
  $'git reset \\\n--hard' $'git push \\\n--force' \
  'git -C a\ b push -f' 'git -C ~/Library/Application\ Support/x reset --hard' 'git -C "a\" b" push -f'; do
  expect_block "$c"
done

# Push and PR create/merge: ask, however spelled
for c in \
  "git push" "git push -u origin feat" "git push origin feat-f" "git push --follow-tags" \
  "git -C /tmp/repo push" "git -c push.negotiate=true push -u origin x" "env git push" \
  "/usr/bin/git push" "gh pr create --fill" "gh pr merge 3" "gh  pr  create" \
  "gh -R x/y pr merge 2" "gh --repo x/y pr create" "gh api -X PUT repos/x/y/pulls/2/merge" \
  "env -u GH_TOKEN gh api --method PUT repos/x/y/pulls/2/merge" \
  "env -u GH_TOKEN gh api repos/x/y/pulls -f title=t -f head=a -f base=main" \
  "sh -c 'git push'" "(git push)" "\$(git push)" "git push;echo ok" "git push&&echo ok" \
  "git push|tee log" "git push -u origin feat && gh pr create -f" \
  "git -C \"dir with space\" push" "git -C 'a b' push -u origin feat" "gh api -XPUT repos/x/y/pulls/2/merge" \
  "git -c user.name=\"A B\" push" 'git -C a\ b push'; do
  expect_ask "$c"
done

# Safe: allowed
for c in \
  "git status" "git checkout .github/x" "git checkout -- src/" "git branch -d feat-fix" \
  "git clean -n" "git reset --soft HEAD~1" "git log --oneline" "gh pr view 3" \
  "gh api repos/x/y/pulls" "npm run build" "echo pushing" "git fetch origin" \
  "env -u GH_TOKEN gh api repos/x/y/pulls/2" "gh api repos/x/y/issues/2/comments -F body=@f" \
  "git checkout main && find . -name x" "git checkout -b feat && cp ../x ." "git restore src/a.ts && ls ." \
  "git stash push -m x" "git commit -m 'docs: explain reset --hard and push -f'" "git checkout -b feat" \
  "git -C \"a b\" commit -m \"fix: push -f docs\"" "git -C \"a b\" stash push -m x" "git -C \"a b\" status" \
  'git -C a\ b status' 'git -C a\ b commit -m "push -f docs"'; do
  expect_allow "$c"
done

# Stays fast on long commands (one grep per pattern, not per line)
big=$(printf 'cat > f.md <<EOF\n'; for i in $(seq 2000); do echo "line $i with some words"; done; echo EOF)
start=$SECONDS
run "$big" >/dev/null
(( SECONDS - start <= 3 )) || { echo "FAIL: 2000-line command took $((SECONDS - start)) s"; fail=1; }

# Fails closed without jq
out=$(echo '{"tool_input":{"command":"ls"}}' | env PATH=/nonexistent /bin/bash "$HOOK" 2>/dev/null; echo "exit=$?")
[[ "$out" == *"exit=2"* ]] || { echo "FAIL: missing jq not blocked"; fail=1; }

# Fails closed on bad input
out=$(echo 'not json' | bash "$HOOK" 2>/dev/null; echo "exit=$?")
[[ "$out" == *"exit=2"* ]] || { echo "FAIL: bad JSON not blocked"; fail=1; }

if [[ $fail -eq 0 ]]; then echo "All hook tests passed"; else exit 1; fi
