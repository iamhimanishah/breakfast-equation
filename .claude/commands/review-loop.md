---
description: Run the PR review loop on a pull request. An independent reviewer comments, the author fixes, and they repeat until both approve (max 3 rounds). Himani merges.
disable-model-invocation: true
---

Run the review loop on PR #$ARGUMENTS in iamhimanishah/breakfast-equation. Follow `docs/pr-review-loop.md` exactly.

Each round:

1. **Review.** Spawn a NEW reviewer agent with fresh context every round, so it judges the PR rather than your intent. Give it the prompt in `docs/pr-review-loop.md` (section "Reviewer prompt") with the PR number and round number filled in. Never review your own PR in your own context.
2. **Read the verdict** in the reviewer's PR comment.
   - `APPROVED`: go to step 4.
   - `CHANGES REQUESTED`: go to step 3.
3. **Fix.** Use `receiving-code-review`. Fix every Required item, and fix or answer every Consider item. Fix Nits if they're cheap. Verify with `verification-before-completion` (build, lint, tests, browser check if UI changed). Push to the PR branch, then post a "Round N fixes" comment that maps each item to a commit or a reason. Next round.
4. **Agree.** If you agree with the approval, post "Author: agree, ready for merge" and add the `ready-for-merge` label. If you disagree with something the reviewer approved, explain why and run one more round.

Stop after round 3 if there is still no approval. Add the `needs-human` label, post a short list of the open disagreements, and tell Himani in chat.

Never merge. Never open a new PR without Himani's approval.
