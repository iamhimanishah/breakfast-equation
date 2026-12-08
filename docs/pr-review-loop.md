# PR review loop

Every PR in this repo goes through an agent review loop before Himani merges it.

```
author opens PR (after Himani approves)
  -> round 1: fresh reviewer agent posts a review comment with a verdict
  -> author fixes, pushes, posts "Round 1 fixes"
  -> round 2: a new fresh reviewer re-reviews
  -> ... until the reviewer says APPROVED and the author agrees
  -> label `ready-for-merge` -> Himani merges by hand
```

## Rules

- **Independence.** The reviewer is a separate agent with fresh context each round. It reads the PR, the thread and the code; it never sees the author's private reasoning.
- **Max 3 rounds.** If there is still no approval after round 3, the author adds `needs-human`, lists the open disagreements on the PR, and tells Himani. There is never a round 4.
- **Approval = verdict + author agreement + label.** GitHub can't let one account approve its own PR, and both agents act as Himani's account. "Approved" needs all three, and the author agrees only once the CodeRabbit check below passes:
  - the reviewer's latest comment says `Verdict: APPROVED`
  - the author has posted "Author: agree, ready for merge"
  - the PR has the `ready-for-merge` label
- **Approval belongs to a commit.** An approval covers only the sha in the verdict header. If any commit lands after it, the author removes `ready-for-merge` and asks a fresh reviewer for a new round.
  - That round counts toward the 3 if the PR's own diff changed.
  - It doesn't count if the commit only brings in the base branch and the PR's own three-dot diff is the same. In that case the reviewer just confirms it, reusing the last round number with "(confirmation)" in the header, for example "round 2 of 3 (confirmation)".
- **Disagreeing.** The author may push back on any item, Required included, by giving the reason in the "Round N fixes" comment, as `receiving-code-review` describes. The next reviewer decides. If the disagreement is still open after round 3, it goes to Himani through `needs-human`. If the author disagrees with an approval, the same rule applies: one more round only if the 3 aren't used up, otherwise `needs-human`.
- **Pushes and new PRs.** Per CLAUDE.md, Claude may open PRs and push review fixes without asking (Himani, 2026-12-03).
- **CodeRabbit comments are always addressed** (Himani, 2026-12-08). CodeRabbit is a separate bot, not a loop reviewer, but nothing it raises goes unanswered.
  - **Where they are:** most findings are inline review comments (`GET pulls/<PR>/comments`, user `coderabbitai[bot]`). Some are only in a review body (`GET pulls/<PR>/reviews`), under headings such as "Architecture findings", "Outside diff range" or "Nitpick comments". Its walkthrough is an issue comment (`GET issues/<PR>/comments`).
  - **What counts:** every finding, inline or in a review body, plus any reply from CodeRabbit that raises a new problem. Replies that only acknowledge a fix, or say a finding stays open until the fix is merged, need no answer.
  - **How:** check each one against the current code. If it's still valid, fix it, test-first where it changes behavior. Either way, answer it with the commit that fixed it or the reason it doesn't apply: on its thread for an inline comment, or in one PR comment that quotes each review-body finding. A silent fix doesn't count.
  - **When:** handle them in the same pass as the loop reviewer's items (step 3 of `/review-loop`). Before agreeing to an approval, check this gate:
    - everything CodeRabbit raised has an answer
    - after your last answer on a CodeRabbit thread, CodeRabbit has responded (its replies can raise new problems)
    - CodeRabbit has finished reviewing the current head: its walkthrough has no "review in progress" or "Currently processing" note, and a "between <base> and <sha>" line ending at the head sha appears in the walkthrough or in one of its review bodies that has content

    The range line sits in different places on different PRs, so look in both. Ignore empty review bodies: CodeRabbit leaves one on the head every time it replies on a thread. Check the gate again right before adding `ready-for-merge`, and put the time of that check in the agreement comment. That way Himani can see whether CodeRabbit commented after it before she merges.
  - **Late comments:** the PR's author owns open CodeRabbit findings until Himani merges, and so does any session that later works on the repo. At the start of every session, and whenever reporting a PR as ready, check open `ready-for-merge` PRs for any CodeRabbit finding without an answer. For each one, take the label off and answer it. A fix on the same PR is a new commit, so it needs a new reviewer round (step 5) while rounds remain; otherwise it goes in a follow-up PR. Recheck the gate, then put the label back.
  - **If it never finishes:** CodeRabbit can be rate-limited (its plan allows about 10 reviews an hour), skipped or paused. If it hasn't finished 30 minutes after the last push, post `@coderabbitai review` once. If it still hasn't finished 30 minutes later, say so on the PR and in chat, and stop. Agree and add the label only after CodeRabbit finishes or Himani explicitly says to go ahead without it.
  - **Where fixes go:** on the same PR while it has rounds left. If it has used round 3, or is merged, the fixes go in a follow-up PR with its own loop: stacked on the parent if the parent is still open, otherwise based on `main`. Post a comment on the parent naming the follow-up PR. For a stacked follow-up, the suggested merge order is the follow-up into the parent first, then the parent into `main`, so `main` (which deploys the site) never runs without the fixes. The order is Himani's call.
  - **Approving the combined head:** merging a stacked follow-up into a parent that has used round 3 is the one exception to "an approval covers only its own commit". The combined head needs no new round when both hold:
    - the parent's approved commit is an ancestor of the combined head
    - the combined head differs from the parent's approved commit only by the follow-up's approved diff (`git diff <parent approved sha> <combined head>` matches the follow-up's own diff at its approved sha)

    The author checks both and rechecks the CodeRabbit gate on the combined head. Then the author comments on the parent with the two approvals, the commands used and the time of the gate check, and puts `ready-for-merge` back. If anything else changed, the parent gets `needs-human`.
- **Himani merges.** Agents never merge.
- **Run it with** `/review-loop <PR number>`.

## What the reviewer checks

| Area | Skill or checklist | When |
|------|-------------------|------|
| Correctness, readability, architecture, simplicity | `code-review-and-quality`, `karpathy-guidelines` | Every PR |
| Tests written first and covering the change | `test-driven-development` (Superpowers), `.claude/references/testing-patterns.md` | Every PR with code |
| Accessibility and UI | `accessibility-engineering`, `frontend-design`, `.claude/references/accessibility-checklist.md` | PRs that change UI |
| Security | `security-and-hardening`, `.claude/references/security-checklist.md` | Every PR (keys, the Worker, user input) |
| Matches the Linear issue | The issue linked in the PR body | Every PR |
| Project rules | `CLAUDE.md` (cited numbers, no keys in the client, no em dashes, PR template filled in) | Every PR |

Vendored third-party files (`.claude/skills/`, `.claude/references/`, licenses) are checked for licensing and paths only, not line by line.

## Severity labels

- **Required:** must be fixed before approval.
- **Consider:** should be fixed or answered with a reason.
- **Nit:** optional polish.
- **FYI:** information only.

The verdict is `APPROVED` only when there are no open Required items, and every Consider item is fixed or answered.

## Reviewer prompt

Use this as the reviewer agent's prompt. Fill in `<PR>` and `<N>`.

> You are the independent reviewer for PR #`<PR>` in iamhimanishah/breakfast-equation, round `<N>` of at most 3 (add "(confirmation)" if this is a confirmation round after a base-branch merge). You did not write this code.
>
> 1. Read `CLAUDE.md` and `docs/pr-review-loop.md`. Then read these skills from `.claude/skills/`: `code-review-and-quality`, `test-driven-development`, `security-and-hardening`, `karpathy-guidelines`. If the PR changes UI, also read `accessibility-engineering` and `frontend-design`. Use `.claude/skills/requesting-code-review/code-reviewer.md` as a checklist of what to look at. Where its severity names or output format differ, this doc's labels (Required, Consider, Nit, FYI) and the comment format below win.
> 2. Read the PR body, the linked Linear issue, and every comment on the PR, including CodeRabbit's inline comments (`GET pulls/<PR>/comments`) and review bodies (`GET pulls/<PR>/reviews`). Each CodeRabbit finding (inline or in a review body), and each CodeRabbit reply that raises a new problem, must have an answer with a fix commit or a reason; an unanswered one is a Required item. Use `env -u GH_TOKEN gh api repos/iamhimanishah/breakfast-equation/...` (REST only; GraphQL is blocked). In rounds 2 and 3, check that each item from the earlier rounds is fixed or answered with a reasonable reason.
> 3. Review the PR's own changes: the three-dot diff against its base branch (`git diff origin/<base>...HEAD`, base from `GET pulls/<PR>`). For stacked PRs, don't review the parent PR's changes.
> 4. Check out the PR head, then run `npm ci`, `npm run build`, `npx oxlint`, and `npm test` if it exists. For UI changes, check the built page at desktop and mobile widths.
> 5. Post ONE comment on the PR (`POST /repos/iamhimanishah/breakfast-equation/issues/<PR>/comments`) in this format:
>
>    ```
>    **Agent review, round <N> of 3[ (confirmation)], at <short sha>**
>
>    Verdict: APPROVED | CHANGES REQUESTED
>
>    - **Required:** ...
>    - **Consider:** ...
>    - **Nit:** ...
>    - **FYI:** ...
>
>    Checked: <commands run and results, skills applied>
>    ```
>
>    Give file:line references and a suggested fix for each item. Skip any category that has nothing in it. Don't invent problems to look thorough, and don't repeat items that are already resolved.
> 6. Do not change code, push, add labels or merge. Reply with the verdict and the comment URL.
