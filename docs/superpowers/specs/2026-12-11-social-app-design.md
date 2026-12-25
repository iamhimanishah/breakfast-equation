# Social app: watch-once recipes between friends

Status: draft for Himani's approval (2026-12-11). Linear: one milestone per phase, issues created after approval. A builder check read it first; its questions and Himani's answers are folded in below.
Visual design: the approved Claude Design prototype "Breakfast Equation" (https://claude.ai/artifact/9c1cCsuwcXSE1KKvJodGHi), built on the Blueberi design system. A copy of its source is in `2026-12-11-social-app-prototype.dc.html` next to this doc, so build sessions can read the SVG action library, face crop and rules code without opening the artifact.

**The prototype wins** on look, layout, copy, motion and flow (Himani, 2026-12-11). The few places where a decision below changes behavior are called out.

## Why

Breakfast Equation grows from a paste-a-recipe nutrition checker into a private social app. Friends send each other breakfast recipes. Each recipe plays once, like a story, with a stick figure wearing the sender's face acting out every step, and then it is gone. The nutrition engine stays, but only as an optional scratch card the recipient can reveal on the last step. Running costs stay as low as possible.

## What people see (decided)

The prototype is the source of truth for layout, copy and motion. In short:

1. **Onboarding.** Welcome, then Google sign-in, then the camera step: live mirrored front camera, dashed oval, "Fit your head in the circle", Snap crops the oval to a round soft-edged head (centered on a detected face when the browser has `FaceDetector`). Camera blocked or missing: "Upload a photo instead", and as a last resort the default blueberry head. Preview on the waving stick figure (Retake, Looks good). Name field prefilled from Google, then the Feed.
2. **Shell.** Left sidebar: logo, Feed, Inbox (unread badge), Friends, Send a recipe, Profile; footer with the signed-in person and Sign out. Centered 640 px column. On phones the sidebar becomes a bottom bar and screens stack (usable, not separately designed).
3. **Feed.** "Maya shared <title> with N friends, <time>". Shared items only, no "cooked" rows (Himani chose shared-only over the prototype). Every accepted friend of the sender sees the item, not only the recipients. Titles only, never recipe content. My call: you see items created while you were friends; removing a friend removes their items from your feed.
4. **Friends.** Accepted friends with their heads. Requests (Accept, Decline). "Invite a friend" keeps the prototype's form with the name field only (no email or phone is collected or stored) and its "Pending invite" row, but Add creates a personal invite link to copy and send yourself; nothing is emailed or texted. A link works once and for 14 days; the pending row shows the days left and can be cancelled, and an expired link says so. Whoever signs in through the link joins and sends you a friend request. Remove a friend. Only accepted friends can receive recipes.
5. **Send a recipe.** Four steps, as mocked: (1) title + pasted text, "Use example" fills Avocado toast; (2) ingredients as the prototype's simple editable rows (name, quantity, unit; add, remove, change), parsed by today's rules parser, with no food matching and no nutrition at send; (3) "Break it down" into steps, each with the figure animation, an action dropdown, and optional "Add your photo or video (optional)". Aim for 5 to 8; a recipe may have 1 to 8, and the sender can add, edit or delete steps. No made-up filler steps; over 8, short steps are merged, never dropped; (4) pick accepted friends, Send, confirmation "Sent to Maya and Leo. They get one watch." with "Preview what they see" (plays locally from what was just made; uses no one's watch; nothing stored), "Go to feed" and "Send another".
6. **Inbox and viewer.** Sealed cards ("Tap to watch. You can only watch once."). New arrivals show a toast and the pink badge. Opening plays it full screen: segmented progress, "Step 2 of 6", large step text, the sender's figure looping that step's action, the sender's media beside it. Click or arrow keys move between steps. Closing or finishing the last step shows "Recipe watched. It's gone now." and the card fades out.
7. **Scratch card.** On the last step, "Scratch to see nutrition (optional)". Scratching shows a 1 second "Calculating..." shimmer, then calories, protein/fat/carbs rings, fiber and 4 key micronutrients, computed in the recipient's browser on scratch: today's matcher picks a USDA food for each of the sender's rows, then today's engine computes. The card says the matches are a best guess and lists the assumptions (matched foods, unit conversions, lines left out). My call: the 4 micronutrients are the top 4 of the engine's 12 by percent of target. Skipping is fine.
8. **Profile.** The person's figure, name, friends count, "Retake my face", "Delete my account".

Today's standalone nutrition tool is removed at switch-over (Himani, 2026-12-11: "Only inside the scratch card"). Its engine and food data stay, used by the scratch card.

**Until switch-over** (Himani, 2026-12-11): a build flag keeps today's tool as the live home page on `main`; the social app is built behind the flag and turned on when the custom domain is ready (S7). The existing anonymous `/parse` and `/branded` keep serving the old tool until then.

## Goals

- Real accounts and real sending between people, on the existing Cloudflare Worker, at near-zero cost for a friends-sized app.
- Watch once is enforced by the server, not the page.
- Faces and media private to accepted friends.
- Every nutrition number keeps today's sourcing rules (USDA, label, or flagged AI estimate).

## Non-goals (v1)

- Magic-link email sign-in (later, for friends without Google).
- An "I cooked it" button; the feed shows shared items only.
- Live push or browser notifications; the inbox polls.
- Unsend, blocking, reporting, moderation tools.
- Phone-specific design.
- Choosing or buying the domain (stubbed, see Deploy).
- Open sign-up: accounts come only through invite links.

## Anti-goals

- Any way to reopen, download or forward a watched recipe from the app.
- Nutrition numbers computed or shown at send time.
- API keys or the session secret in the client bundle.
- A paid service needed just to run it.

## Approaches considered

1. **D1 in the existing Worker (chosen).** New `/api/*` routes in today's Worker, one D1 SQL database for people, friendships, recipes and the feed, R2 for media. Friends and feed are plain SQL; watch-once is one atomic `DELETE ... RETURNING`. One Worker to deploy. Picked by Himani, 2026-12-11.
2. **A Durable Object per user.** Strong per-user consistency, like today's `Caps` and `ReplyCache`, but friends and feed need cross-object calls and more code.
3. **D1 in a second Worker.** Same design, smaller blast radius, but two deploys and two configs.

## Decisions (Himani, 2026-12-11)

| Topic | Decision |
|-------|----------|
| Backend | Real, on the existing Worker, D1 + R2 |
| Placement | Social app replaces the home page; old tool removed |
| Look | Blueberi design system, as mocked (Blueberi blues, Baloo 2, Inter) |
| Sign-in | Google sign-in |
| Session | Custom domain shared by site and Worker, secure cookies |
| Media | Cloudflare R2 |
| Watch once | Server deletes the recipe and its media the moment it is opened |
| Break it down | Rules in the browser first; the Worker's OpenAI call only when rules give fewer than 5 steps |
| Friends | Invite link |
| Feed | Shared items only |
| New recipes | Poll about every 30 s while the page is open |
| Scratch numbers | Recipient's browser auto-matches the sender's rows on scratch and computes, marked as a best guess |
| Ingredient rows at send | Exactly the prototype's simple rows; no matching at send |
| Invites | Prototype's form, name only, which creates a link to copy; nothing sent |
| Sign-up | Invite link only; the first account is the owner email in Worker config |
| AI endpoints | Require sign-in once the social app is on; per-user limits beside per-IP ones |
| Feed reach | All of the sender's accepted friends |
| Few steps | 1 to 8 steps allowed, no filler, sender edits |
| Unopened recipes | Deleted with their media after 30 days |
| Preview | Keep "Preview what they see" |
| Live site meanwhile | Build flag keeps today's tool live until switch-over |
| Prototype vs spec | Prototype wins, except shared-only feed |
| Mobile | Desktop first, usable on phones |
| Faces | Accepted friends only |
| Account controls | Delete my account, Remove a friend, Sign out |
| Domain | Decide later; build against a config setting |
| Testing | Unit tests + local `wrangler dev` with a test-only sign-in stub; Himani deploys and checks real Google sign-in |
| Linear | A milestone per phase, one PR-sized issue each |
| S3 shipping (2026-12-23) | One plan, two PRs: HIM-217 first, HIM-218 stacked on it |
| Reduced motion (2026-12-23) | Each action holds one still key pose |
| Stored face (2026-12-23) | 256 x 256 WebP with transparency; PNG when the browser can't encode WebP |
| Profile edits (2026-12-23) | Retake my face, Edit my name, Go back to the blueberry head |
| Skip face step (2026-12-23) | A small "Skip for now" link gives the blueberry head |
| Upload crop (2026-12-23) | Auto-center (FaceDetector where available, else center), then drag and zoom |
| Accounts from before S3 (2026-12-23) | Onboarding once on next sign-in, current name prefilled |
| Name length (2026-12-23) | 1 to 40 characters, trimmed |
| S4 shipping (2026-12-23) | One plan, two PRs: Friends (HIM-219) first, Feed (HIM-220) stacked on it |
| Invite form (2026-12-23) | Name only; no email or phone is collected or stored |
| Invite expiry (2026-12-23) | 14 days; the pending row shows days left and can be cancelled; an expired link says so |
| Remove a friend (2026-12-23) | A confirm dialog first, then a quiet removal: no notice to them, and both lists and feeds drop each other |
| Re-friending (2026-12-23) | An existing account that opens a new, open invite link from someone it has no friendship row with spends the link and sends that person a friend request, in one batch; a link from an existing friend, a pending pair, or your own link just signs you in and stays open |
| Sent requests (2026-12-24) | The requester sees a Sent row with Withdraw |
| Feed length (2026-12-23) | Newest 30, then "Show more" for the next 30 |
| Feed refresh (2026-12-23) | Checks every 30 s while the page is visible; new items show a "New items" pill instead of jumping the list |
| Request badge (2026-12-23) | Count badge on Friends in the sidebar and phone bar |
| Feed times (2026-12-23) | "just now", "5 min ago", "3 h ago", "yesterday", then "Dec 12" (with the year if not this year); the exact time on hover |
| S5 shipping (2026-12-24) | One plan, two PRs: Break it down first, the send flow stacked on it |
| Step media (2026-12-24) | Photos and short videos; the browser shrinks photos to at most 1600 px; videos up to 30 s and 25 MB upload as they are |
| Upload time (2026-12-24) | As soon as it is attached; S6's daily cleanup removes uploads from abandoned drafts |
| Send drafts (2026-12-24) | Title, text, rows and steps (not media) kept on this device, with "Start over" |
| AI limit (2026-12-24) | 10 AI breakdowns a day per person, on top of the site-wide cap |
| AI offer (2026-12-24) | Only when the rules give fewer than 5 steps |
| Recipients (2026-12-24) | Tick friends, plus "Select all" |

## How it fits together

- **Site:** the same Vite + React app, now served from the custom domain (GitHub Pages with a CNAME). Client-side routes (`/`, `/inbox`, `/friends`, `/send`, `/profile`, `/invite/:code`) with a `404.html` fallback for Pages.
- **Worker:** `api.<domain>` (or `<domain>/api` via a route; builder's call). Existing `POST /parse` and `POST /branded` stay. New routes under `/api/`.
- **Auth:** the browser gets a Google ID token from Google Identity Services and posts it to `POST /api/session`. The Worker verifies it against Google's public keys (issuer, audience = our client ID, expiry), upserts the person, and sets an `HttpOnly; Secure; SameSite=Lax` session cookie scoped to the domain. Sessions are random IDs stored in D1, 30 day sliding expiry. Every mutating route checks the `Origin` header. Sign out deletes the session.
- **Data (D1):** `users` (id, google_sub, name, email, face_key, created_at), `sessions`, `friendships` (pair, status pending/accepted, requested_by), `invites` (code, owner, invitee name, expires 14 days after creation, single use), `recipes` (id, sender, recipient, title, payload JSON, created_at), `feed_items` (sender, title, recipient_count, created_at). One `recipes` row per recipient, so watch-once is per person.
- **Sign-up:** `POST /api/session` creates a new user only with a valid invite code, or when the Google email equals the owner email in Worker config (the first account). Otherwise it refuses with a friendly "You need an invite" page.
- **Recipe payload:** title, steps (text, action, optional media key and type), ingredient rows (name, quantity, unit) and servings if given. No food matches, no nutrition totals.
- **Media (R2):** `faces/<user>` and `media/<sender>/<upload>`. Uploads go through the Worker with size and type checks (images up to 5 MB, video up to 25 MB and 30 s; builder may tune). Reads go through the Worker, which checks friendship (faces) or that the requester is the recipient of an unopened or currently open recipe (step media).
- **Watch once:** `POST /api/recipes/:id/open` runs `DELETE FROM recipes WHERE id = ? AND recipient = ? RETURNING payload` and returns the payload with short-lived signed media URLs (about 15 minutes, enough to watch). The R2 objects are deleted right after the URLs expire (a scheduled cleanup or a delayed delete). A refresh mid-watch loses the recipe; that is intended.
- **Polling:** `GET /api/inbox` returns sealed cards (sender, title, id) only; the page polls about every 30 s while visible and shows the toast for new ids.
- **Break it down:** a small rules module (sentence split + keyword-to-action, as in the prototype, without its filler padding) runs in the browser. Under 5 steps, the page offers to call a new signed-in Worker endpoint that asks OpenAI for 5 to 8 short steps with actions from the fixed list of 11. It counts against the AI caps and rate limits. Declined, capped or failed: keep the rule steps and let the sender edit.
- **Scratch card:** on the first scratch, the recipient's browser loads the bundled foods data (as today, about 0.5 MB), runs the rules parser and `draftRecipe` matcher on the payload's rows, then `analyzeRecipe`. Unmatched rows are left out and listed. No AI call on scratch.
- **Expiry and cleanup:** a daily Worker cron deletes unopened recipes older than 30 days with their media, and media of opened recipes whose watch window has passed. My call: removing a friend does not delete unopened recipes between you; they still expire.
- **Stick figure:** the prototype's SVG action library (11 actions plus wave) becomes a React component; the head is the sender's face image overlaid.
- **Delete my account:** deletes the user's sessions, friendships, invites, unopened recipes they sent and received, feed items, face and media, then signs out.

## Deploy (Himani does these)

- Buy a domain later. Until then the domain is one config value (site `VITE_` setting and Worker `ALLOWED_ORIGINS`/cookie domain), so nothing in code names it.
- Create the Google OAuth client (Web), the D1 database and the R2 bucket, and add bindings and the client ID to `wrangler.jsonc`. `docs/deploy-worker.md` gets the new steps.

## Phases (Linear milestones, one PR-sized issue each)

- **S1 Backend foundation:** D1 schema and migrations, R2 binding, Google ID token verification, sessions, sign out, origin checks, test sign-in stub for local dev.
- **S2 App shell and theme:** build flag, Blueberi tokens and fonts, router, sidebar/bottom bar, signed-out welcome. The old tool stays the default until S7.
- **S3 Onboarding and faces:** camera, snap and crop, upload fallback, default head, stick figure component and action library, face upload/serve, name, Profile with Retake.
- **S4 Friends and feed:** invite form that makes links, invite-only sign-up, requests, accept/decline/remove, feed API and page.
- **S5 Send a recipe:** four-step flow, ingredient rows, rules breakdown + AI fallback endpoint, step media upload, send API, feed item, preview.
- **S6 Inbox, viewer, scratch:** inbox API and polling, toast and badge, watch-once open, story viewer, daily cleanup and 30 day expiry, scratch card on the engine.
- **S7 Account and launch:** delete my account, sign-in required on AI endpoints, remove the old tool, README and deploy guide, custom domain switch-over, accessibility and phone-width pass.

## Left to the builder

- Exact table columns, indexes and migration tooling.
- `api.` subdomain versus a path route.
- Media size limits and the cleanup mechanism.
- Component and file layout, and how the prototype's SVG figure code is split.
- Test strategy details beyond: unit tests for every API route and rules module, written first.
