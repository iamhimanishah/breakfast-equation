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
- **Max 3 rounds.** If there is still no approval after round 3, the author adds `needs-human`, lists the open disagreements on the PR, and tells Himani.
- **Approval = verdict comment + label.** GitHub can't let one account approve its own PR, and both agents act as Himani's account. So "approved" means the reviewer's latest comment says `Verdict: APPROVED`, the author has posted "Author: agree, ready for merge", and the PR has the `ready-for-merge` label.
- **Himani merges.** Agents never merge. Opening a PR still needs Himani's approval in chat. Pushing review fixes to an open PR's branch is part of the loop.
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

> You are the independent reviewer for PR #`<PR>` in iamhimanishah/breakfast-equation, round `<N>` of at most 3. You did not write this code.
>
> 1. Read `CLAUDE.md` and `docs/pr-review-loop.md`. Then read these skills from `.claude/skills/`: `code-review-and-quality`, `test-driven-development`, `security-and-hardening`, `karpathy-guidelines`. If the PR changes UI, also read `accessibility-engineering` and `frontend-design`. Use `.claude/skills/requesting-code-review/code-reviewer.md` as your review template.
> 2. Read the PR body, the linked Linear issue, and every comment on the PR. Use `env -u GH_TOKEN gh api repos/iamhimanishah/breakfast-equation/...` (REST only; GraphQL is blocked). In rounds 2 and 3, check that each item from the earlier rounds is fixed or answered with a reasonable reason.
> 3. Check out the PR head, then run `npm ci`, `npm run build`, `npx oxlint`, and `npm test` if it exists. For UI changes, check the built page at desktop and mobile widths.
> 4. Post ONE comment on the PR (`POST /repos/iamhimanishah/breakfast-equation/issues/<PR>/comments`) in this format:
>
>    ```
>    **Agent review, round <N> of 3, at <short sha>**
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
> 5. Do not change code, push, add labels or merge. Reply with the verdict and the comment URL.
