# S4 Friends and Feed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people invite friends with a copyable link, accept, decline and remove friends, and see a feed of what their friends shared, all on the real Worker.

**Architecture:** Part A (HIM-219) adds migration 0003, invite and friendship functions, and Worker routes. It makes invite sign-up atomic with an expiry, then builds the Friends page and the sidebar request badge. Part B (HIM-220) adds the feed query with its visibility rule, the feed route, and the Feed page: a page of 30 items with "Show more", polling every 30 s while visible, and relative times. Nothing sends recipes yet (S5), so feed tests seed `feed_items` rows directly, and a dev-only route seeds them for the browser check.

**Tech Stack:** React 19, React Router 8, Vitest with jsdom and Testing Library, Cloudflare Worker with D1, node:sqlite D1 adapter in Worker tests.

**Spec:** `docs/superpowers/specs/2026-12-11-social-app-design.md` (Product flow 3 Feed and 4 Friends, Data, Sign-up). Look and copy: `docs/superpowers/specs/2026-12-11-social-app-prototype.dc.html` (Friends markup around lines 240 to 300; feed rows around 190 to 235 and the `FEED` data at 704).

**Linear:**
- Tasks 1 to 4 are HIM-219 (PR A, branch `feat/him-219-friends` from main).
- Tasks 5 to 7 are HIM-220 (PR B, branch `feat/him-220-feed` from PR A's branch).
- Carried in, as comments on HIM-219:
  - invite codes with at least 128 random bits;
  - atomic sign-up;
  - names made only of zero-width characters;
  - Google names stored unfiltered;
  - the stale upload error on Skip.
  The other parked S3 items stay parked.

## Decisions made with Himani for S4 (2026-12-23)

| Topic | Decision |
|-------|----------|
| Shipping | One plan, two PRs: Friends first, Feed stacked on it |
| Invite form | Name only; no email or phone is collected or stored |
| Invite expiry | 14 days; the pending row shows days left and can be cancelled; an expired link says so |
| Remove a friend | A confirm dialog first, then a quiet removal: no notice to them, and both lists and feeds drop each other |
| Re-friending | An existing account that opens a new, open invite link from someone it has no friendship row with spends the link and sends that person a friend request, in one batch; a link from an existing friend, a pending pair, or your own link just signs you in and stays open |
| Sent requests (2026-12-24) | The requester sees a Sent row with Withdraw |
| Feed length | Newest 30, then "Show more" for the next 30 |
| Feed refresh | Checks every 30 s while the page is visible; new items show a "New items" pill instead of jumping the list |
| Request badge | Count badge on Friends in the sidebar and phone bar |
| Feed times | "just now", "5 min ago", "3 h ago", "yesterday", then "Dec 12" (with the year if not this year); the exact time on hover |

Task 1 adds these rows to the spec's decisions table. It also replaces the spec's invite description (name, email or phone) with name only.

## Global Constraints

- No em dashes in code, comments, copy, docs or commit messages.
- Responses expose only `{id, name, faceKey}` for other people. Never an email, Google id, or another user's invite codes.
- Invite codes:
  - 16 random bytes from `crypto.getRandomValues`, base64url without padding (22 characters).
  - Valid for 14 days (`expires_at = created_at + 14 * 86_400_000`).
  - Single use.
  - Only their owner can list or cancel them.
- Sign-up through an invite is one D1 batch: create the user, claim the invite and create the pending friendship, all or nothing. An expired, cancelled or used code creates no rows.
- Friendships:
  - One row per pair, smaller id first.
  - Only the person who did not request may accept.
  - Either person may decline (pending) or remove (accepted); both delete the row.
  - Removing does not delete unopened recipes (spec).
- Feed visibility:
  - A viewer sees their own items.
  - They also see an accepted friend's items created at or after that friendship's `accepted_at`.
  - They never see items from pending friends, strangers or removed friends.
  - Titles only.
- Names: trimmed, 1 to 40 characters by `String.length`, no control or bidi characters (S3 rule). Also refused when nothing visible is left after removing zero-width characters (`\u200B-\u200D\u2060\uFEFF`). A Google name is cleaned the same way at sign-up: hidden characters removed, then cut to 40. If it ends up empty, the name is "Friend".
- Every state-changing route keeps the Origin check (403 before any DB work) and requires a session. A participant-only route answers 404 to anyone else.
- Never log names, emails, tokens, cookies or invite codes. A log line's path shows `/api/invites/<redacted>` in place of a code.
- Look follows the prototype (Blueberi tokens, scoped under `.social-app`). Text contrast at least 4.5:1, tap targets at least 44 px, and an accessible name on every control.
- New behavior gets a failing test first. Before each PR:
  - root `npm test`, `npm run build`, `npx oxlint` (0 warnings);
  - in `worker/`, `npm test` and `npm run typecheck`;
  - a browser check at 1440 and 390 px with the local Worker.

## Review Focus

1. An expired, cancelled or already used invite at sign-up must give a clear message and create nothing. Two people racing for one code: exactly one account is made. Task 1 and Task 2 tests.
2. Accept, decline and remove must work only for the two people in the friendship, and accept only for the person who did not request. Anyone else gets 404. Task 2 tests.
3. The feed must never show items from a stranger, a pending friend, a removed friend, or from before the friendship was accepted. Task 5 tests, one per case.
4. Feed polling must stop when the tab is hidden and when the page unmounts. "Show more" must not duplicate or skip items when new ones arrive in between, so the cursor is `(created_at, id)`, not an offset. Task 6 tests.
5. Copying an invite link must work when the Clipboard API is missing or refused: fall back to a selected read-only field with "Press Ctrl+C or Cmd+C to copy". Task 3 test.

---

## Part A: HIM-219 (PR A)

### Task 1: Migration, invite and friendship data, atomic sign-up, name hygiene

**Files:**
- Create: `worker/migrations/0003_invites.sql`
- Modify:
  - `worker/src/social/db.ts`, `worker/src/social/api.ts` (sign-up path only)
  - `worker/test/db.test.ts`, `worker/test/schema.test.ts`, `worker/test/api.test.ts` (sign-up cases)
  - the spec's decisions table and invite description

**Interfaces:**
- Migration:
  - `ALTER TABLE invites DROP COLUMN invitee_contact;`
  - `ALTER TABLE invites ADD COLUMN expires_at INTEGER;`
  - `UPDATE invites SET expires_at = created_at + 1209600000 WHERE expires_at IS NULL;`
  - Existing open invites keep 14 days from when they were made.
- Produces in `db.ts`:
  - `type Person = { id: string; name: string; faceKey: string | null }` (`faceKey` is the raw key here; the API maps it).
  - `createInvite(db, ownerId: string, inviteeName: string, now: number): Promise<{ code: string; inviteeName: string; createdAt: number; expiresAt: number }>`
  - `listOpenInvites(db, ownerId: string, now: number)`: unused and unexpired, newest first, same shape.
  - `cancelInvite(db, ownerId: string, code: string): Promise<boolean>`: deletes only an unused invite owned by `ownerId`.
  - `findOpenInvite(db, code, now)` now also requires `expires_at > now`.
  - `listFriends(db, userId: string): Promise<Person[]>`: accepted only, by name.
  - `listRequests(db, userId: string): Promise<Person[]>`: pending where the other person requested, newest first.
  - `countRequests(db, userId: string): Promise<number>`
  - `acceptRequest(db, userId: string, otherId: string, now: number): Promise<boolean>`: only when pending and `requested_by = otherId`; sets `status = 'accepted'`, `accepted_at = now`.
  - `removeFriendship(db, userId: string, otherId: string): Promise<boolean>`: deletes the pair's row in any status.
  - `signUpWithInvite(db, who: { googleSub; email; name }, code: string, now: number): Promise<User | null>`: one `db.batch`. The insert, the claim and the friendship each run only if the invite is open and unexpired (for example `INSERT ... SELECT ... WHERE EXISTS (...)`), so a failed claim inserts nothing. Returns the new user, or null when the code was not open.
  - `cleanName(raw: string): string`: the Google-name rule from Global Constraints.
- `admit` in `api.ts` uses `signUpWithInvite`. It keeps: an existing account signs in as itself (and, per the Re-friending decision added in PR #39 review, spends a new link from someone it has no friendship with and sends them a request); the owner email needs no invite; and if the same Google account races two first sign-ins, the loser adopts the account the winner made.
- An unknown code gives 403 `invite_needed`, as today. Add 403 `invite_expired` ("This invite has expired. Ask your friend for a new link.") for a code that exists but is expired or cancelled. A cancelled invite is deleted, so it answers `invite_needed`; that is accepted.

- [ ] **Step 1: Write the failing tests:**
  - The migration keeps existing invites and gives them `expires_at`.
  - `createInvite` gives a 22-character base64url code, and 1000 codes are all different.
  - `listOpenInvites` leaves out used, expired and other owners' invites.
  - `cancelInvite` refuses another owner's invite and a used one.
  - `acceptRequest` works only for the non-requester.
  - `removeFriendship` works in either order.
  - `countRequests` counts only incoming pending.
  - `signUpWithInvite` creates the user, uses the invite and makes the pending friendship.
  - With an expired code it returns null and leaves the users, invites and friendships tables unchanged.
  - Two calls with one code: exactly one user.
  - `cleanName`:
    - `'\u200B'` gives "Friend";
    - a 60-character name is cut to 40;
    - `'Ma\u202Eya'` gives "Maya".
  - API: signing in with an expired code gives 403 `invite_expired` and no user.
- [ ] **Step 2: Run, see them fail, implement, run, see them pass.**
- [ ] **Step 3: Commit** `feat(worker): invites with expiry, atomic invite sign-up, friend lookups (HIM-219)`.

### Task 2: Worker routes for invites and friends

**Files:**
- Modify: `worker/src/social/api.ts`, `worker/test/api.test.ts`

**Interfaces:**
- Consumes the Task 1 functions.
- Produces routes (session required; state-changing ones keep the Origin check):
  - `GET /api/friends` returns `{ friends: Person[], requests: Person[], invites: { code, name, createdAt, expiresAt }[] }`. Here `Person` is `{id, name, faceKey}` with `faceKey` as the opaque version.
  - `POST /api/invites` `{name}` returns 201 `{ invite }`. A bad name gives 400 `bad_name` (same rule as `chosenName`, plus the zero-width rule). There is a cap of 20 open invites per person: the 21st gives 429 `too_many_invites` ("You have 20 open invites. Cancel one to make another.").
  - `DELETE /api/invites/:code` returns 204, or 404 when it isn't the caller's open invite.
  - `POST /api/friends/:id/accept` returns 200 `{ friend: Person }`, or 404.
  - `DELETE /api/friends/:id` returns 204 (decline or remove), or 404.
  - `GET /api/me` adds `requestCount: number` to the signed-in user's own object.
- `chosenName` also refuses names that are only zero-width characters. Apply the same rule to the name and onboarding routes.
- The request log line replaces an invite code in the path with `<redacted>`.

- [ ] **Step 1: Write the failing tests:**
  - Each route works for its owner or participant.
  - A stranger gets 404 on accept and on delete.
  - The requester gets 404 trying to accept their own request.
  - Another person's invite code gets 404 on cancel.
  - A foreign Origin gets 403 with no DB touched.
  - Signed out gets 401 `signed_out` on the GETs and the writes.
  - The 21st invite gets 429.
  - A name of `'\u200B\u200B'` gets 400 `bad_name`.
  - `/api/me` shows `requestCount`.
  - The `/api/friends` body contains no email, `google_sub`, raw face key, or code that isn't the caller's.
  - The log line for `DELETE /api/invites/<code>` does not contain the code.
- [ ] **Step 2: Run, see them fail, implement, run, see them pass.**
- [ ] **Step 3: Commit** `feat(worker): invite and friend routes (HIM-219)`.

### Task 3: Friends page, request badge, invite messages

**Files:**
- Create: `src/social/Friends.tsx`, `src/social/Friends.test.tsx`
- Modify:
  - `src/social/api.ts`: `Me` gains `requestCount`; add `getFriends`, `createInvite`, `cancelInvite`, `acceptFriend`, `removeFriend`, `inviteLink(code)` (the absolute site URL `<origin><BASE_URL>invite/<code>`), and error codes `invite_expired` and `too_many_invites` with their messages.
  - `src/social/pages.tsx` (remove the old Friends placeholder), `src/social/SocialApp.tsx` (route), `src/social/Shell.tsx` (Friends badge from `me.requestCount`).
  - `src/social/name.ts` (the zero-width rule, same message as hidden characters).
  - `src/social/Onboarding.tsx` (clear the old error at the start of `skip()`).
  - `src/social/Welcome.tsx` (show the `invite_expired` message).
  - `src/social/theme.css`.

**Interfaces:**
- Consumes the Task 2 routes, `Head` from `src/social/Head.tsx`, and `faceUrl`.
- Page, in the prototype's order and look:
  - **Header:** "Friends", then "N friends. Only friends can receive your recipes." ("1 friend" for one), then "Invite a friend".
  - **Invite card:** a Name field, Cancel, and "Make link". On success the card shows the link in a read-only field with "Copy link" (copied: "Copied" for 2 s) and "Send it to them yourself. It works once and expires in 14 days."
  - **Requests:** head, name, "Wants to swap breakfast recipes", Decline and Accept. Each button's accessible name includes the person's name.
  - **Your friends:** head, name, the "Can receive recipes" pill, and a "Remove" button named "Remove <name>". Remove opens a native `<dialog>` titled "Remove <name>?", reading "You'll stop seeing each other's shares. They won't be told.", with Cancel and Remove. Focus returns to a sensible control.
  - **Invites:** a dashed circle, the name, "Expires in N days" ("today" when under a day), the "Pending invite" pill, and "Cancel invite" named "Cancel invite for <name>".
- After each action the list refreshes from `GET /api/friends`, and `setMe` updates `requestCount`.
- Busy buttons use `aria-disabled` plus a guard (S3 pattern). Errors show in a polite live region near the action.
- **Empty states:**
  - With no friends and no invites: "Invite a friend to start swapping breakfasts."
  - With no requests, the Requests section is hidden.
- **Sidebar and phone bar:** the Friends item shows a badge with `requestCount` when above 0. Its accessible name is "Friends, N requests". Same red as the Inbox badge.

- [ ] **Step 1: Write the failing tests:**
  - It renders the friends, requests and invites from a mocked API.
  - Make link calls `createInvite` and shows the link and "Copy link".
  - Copy uses `navigator.clipboard.writeText`, then shows "Copied".
  - With no `navigator.clipboard`, or a rejecting one, it selects the field text and shows the fallback hint.
  - Accept and Decline call the API and update the lists and the badge.
  - The Remove dialog: Cancel does nothing, and Remove calls `removeFriend`.
  - Cancel invite calls `cancelInvite`.
  - The 429 message shows.
  - The badge shows the count with that accessible name, and shows nothing at 0.
  - `checkName('\u200B')` is invalid with the hidden-character message.
  - Welcome shows the `invite_expired` message.
  - In Onboarding, Retake after an upload error, then Skip, leaves no stale error on the name step.
- [ ] **Step 2: Run, see them fail, implement, run, see them pass.**
- [ ] **Step 3: Browser check** with the local Worker at 1440 and 390 px:
  - Owner A makes a link.
  - User B signs in through it (dev sign-in with `invite`) and onboards.
  - A sees the request and the badge, and accepts.
  - Both see each other.
  - A removes B with the dialog.
  - Make a link, cancel it, and check the link now says it needs an invite.
  - Set an invite's `expires_at` in the past by SQL, and check the link shows the expired message.
- [ ] **Step 4: Commit** `feat: friends page with invite links, requests and remove (HIM-219)`.

### Task 4: PR A

- [ ] **Step 1:** Run every check in Global Constraints. Then open PR A with the template. The PR notes that migration 0003 must be applied remotely before deploying.

---

## Part B: HIM-220 (PR B, stacked on PR A)

### Task 5: Feed query and route

**Files:**
- Modify: `worker/src/social/db.ts`, `worker/src/social/api.ts`, `worker/test/db.test.ts`, `worker/test/api.test.ts`

**Interfaces:**
- Produces in `db.ts`:
  - `type FeedRow = { id: string; sender: Person; title: string; recipientCount: number; createdAt: number }`
  - `listFeed(db, viewerId: string, opts: { before?: { createdAt: number; id: string }; limit: number }): Promise<FeedRow[]>`
  - Ordering is `created_at DESC, id DESC`, with the visibility rule from Global Constraints done in SQL (join friendships on the sorted pair, `status = 'accepted'`, `fi.created_at >= f.accepted_at`, or `sender_id = viewer`).
  - Add an index if the query needs one, as a migration `0004_feed_index.sql` only if `EXPLAIN QUERY PLAN` shows a scan of `feed_items` for the friend branch. Note what you saw in the report.
- Produces the route `GET /api/feed?before=<createdAt>.<id>&limit=30`, which returns `{ items: FeedItem[], next: string | null }`.
  - `FeedItem` is the `FeedRow` with `sender` as `{id, name, faceKey}` (opaque version).
  - The query asks for limit + 1 rows to decide `next`.
  - `limit` is clamped to 1 to 50, default 30.
  - A malformed `before` gives 400 `bad_request`.
  - A session is required (401 `signed_out` otherwise).
- Produces the dev-only route `POST /api/dev-feed-item` `{ title, recipientCount }`, answering only when `DEV_AUTH` is on and on localhost (same guard as `/api/dev-session`). It inserts a feed item for the signed-in user, for the browser check until S5 exists.

- [ ] **Step 1: Write the failing tests:**
  - The viewer's own item shows.
  - An accepted friend's item made after acceptance shows.
  - These do not show: an item made before acceptance; a pending friend's item; a stranger's item; a removed friend's item.
  - Ordering by time then id, with equal timestamps.
  - Paging 65 items in pages of 30 returns 30, 30 and 5 with no duplicates, even when 3 new items are inserted between page 1 and page 2.
  - `next` is null on the last page.
  - A bad `before` gives 400.
  - Signed out gives 401.
  - `dev-feed-item` gives 404 without `DEV_AUTH` or off localhost.
  - The response holds no email or raw face key.
- [ ] **Step 2: Run, see them fail, implement, run, see them pass.**
- [ ] **Step 3: Commit** `feat(worker): feed of friends' shares with a time and id cursor (HIM-220)`.

### Task 6: Feed page

**Files:**
- Create:
  - `src/social/Feed.tsx`, `src/social/Feed.test.tsx`
  - `src/social/time.ts` with `src/social/time.test.ts`
  - `src/social/usePolling.ts` (or inline, if only the feed uses it)
- Modify: `src/social/api.ts` (`getFeed(before?: string)`), `src/social/pages.tsx` (remove the old Feed placeholder), `src/social/SocialApp.tsx`, `src/social/theme.css`

**Interfaces:**
- Produces in `time.ts`: `formatWhen(t: number, now: number, locale?: string): string`:
  - under 1 minute: "just now";
  - under 1 hour: "N min ago";
  - under 24 hours: "N h ago";
  - the previous calendar day: "yesterday";
  - otherwise "Dec 12", or "Dec 12, 2025" in another year (local time).
  - `exactWhen(t)` gives the full date and time for the `title` and `<time dateTime>`.
- **Page:**
  - The heading and lede as today.
  - Rows match the prototype: head, "**Maya** shared **Matcha chia pudding** with 4 friends" ("1 friend" for one; "You" for your own items), and the time in a `<time>` element.
  - A "Show more" button while `next` is set.
  - The empty state as today.
  - Loading state, plus an error with Retry.
- **Polling:**
  - Every 30 s while `document.visibilityState === 'visible'`, fetch the first page.
  - If its newest item differs from the one shown, show a "New items" pill (a button). Pressing it replaces the list with the fresh first page and moves focus to the first row.
  - Polling stops when the tab is hidden and when the page unmounts. A poll that fails stays silent and tries again next time.
  - When the tab becomes visible again, fetch once right away.

- [ ] **Step 1: Write the failing tests:**
  - `formatWhen` for each band, including midnight boundaries and another year.
  - The feed renders rows with the right wording for own, one-friend and many-friend items.
  - "Show more" appends the next page and hides when `next` is null.
  - With fake timers: a poll after 30 s with a new top item shows the pill, and pressing it shows the new item first.
  - No poll runs while hidden, and one runs right away on becoming visible.
  - Unmount clears the timer (no fetch after unmount).
  - A failed poll shows no error.
  - The first-load error shows Retry.
- [ ] **Step 2: Run, see them fail, implement, run, see them pass.**
- [ ] **Step 3: Browser check** with the local Worker. A and B are friends, and items are seeded with `dev-feed-item` from both:
  - Both see both items.
  - Seed one more while the page is open; within about 30 s the pill appears.
  - After A removes B, B's items leave A's feed.
  - Check at 1440 and 390 px.
- [ ] **Step 4: Commit** `feat: feed page with show more, live refresh and relative times (HIM-220)`.

### Task 7: Whole-flow check and PR B

- [ ] **Step 1:** Run every check in Global Constraints. Then open PR B against main (rebased if PR A has merged) with the template.
