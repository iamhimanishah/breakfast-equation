---
description: Run the PR review loop on a pull request. An independent reviewer comments, the author fixes, and they repeat until both approve (max 3 rounds). Himani merges.
disable-model-invocation: true
---

Run the review loop on PR #$ARGUMENTS in iamhimanishah/breakfast-equation. Follow `docs/pr-review-loop.md` exactly.

Each round:

1. **Review.** Spawn a NEW reviewer agent with fresh context every round, so it judges the PR rather than your intent. Give it the prompt in `docs/pr-review-loop.md` (section "Reviewer prompt") with the PR number and round number filled in (add "(confirmation)" for a confirmation round after a base-branch merge). Never review your own PR in your own context.
2. **Read the verdict** in the reviewer's PR comment.
   - `APPROVED`: go to step 4.
   - `CHANGES REQUESTED`: go to step 3.
3. **Fix.** Use `receiving-code-review`. Fix every Required item, and fix or answer every Consider item. Fix Nits if they're cheap. Handle every open CodeRabbit comment in the same pass, as `docs/pr-review-loop.md` ("CodeRabbit comments") describes. To push back on an item, Required included, give the reason in the fixes comment, and the next reviewer decides. Verify with `verification-before-completion` (build, lint, tests, browser check if UI changed). Push to the PR branch, then post a "Round N fixes" comment that maps each item to a commit or a reason. Next round.
4. **Agree.** First check the CodeRabbit gate in `docs/pr-review-loop.md`:
   - CodeRabbit has finished on the current head: no "in progress" note in its walkthrough, and a "between <base> and <sha>" line ending at the head sha in the walkthrough or a non-empty review body.
   - Everything it raised, inline or in a review body, has an answer.
   - It has responded after your last answer on its threads.

   If it found new problems, fix them as in step 3. A fix pushed now goes through step 5, unless round 3 is already used; then the fixes go in a follow-up PR. If CodeRabbit hasn't finished, follow "If it never finishes" and stop until it finishes or Himani says to go ahead. Check the gate again right before adding the label, and give that check's time in the agreement comment. Then, if you agree with the approval, post "Author: agree, ready for merge" and add the `ready-for-merge` label. If you disagree with something the reviewer approved, explain why. Run one more round only if fewer than 3 have been used; otherwise go to `needs-human`.
5. **New commits after approval.** Remove `ready-for-merge` and run a new round on the new head. It counts toward the 3 unless the commit only brings in the base branch and the PR's own diff is unchanged. Any unanswered CodeRabbit finding on a labelled PR reopens step 4's gate. The author (or any later session; see "Late comments" in the doc) takes the label off and answers it. A fix on the same PR needs a new round first. Then the author rechecks the gate and puts the label back.

Stop after round 3 if there is still no approval. There is no round 4. Add the `needs-human` label, post a short list of the open disagreements, and tell Himani in chat.

Never merge. Opening PRs and pushing review fixes don't need approval (CLAUDE.md); only Himani merges.
