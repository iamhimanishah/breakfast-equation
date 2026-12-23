# S1 Backend Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the existing Worker a D1 database, an R2 binding, Google sign-in, sessions and invite-only sign-up, so later phases have signed-in people to build on.

**Architecture:** New code lives in `worker/src/social/`. `index.ts` sends any `/api/*` path to `handleApi` before the existing `/parse` and `/branded` handling, which does not change. Tests run SQL against Node's built-in `node:sqlite` through a small D1-shaped adapter, applying the same migration files wrangler applies.

**Tech Stack:** Cloudflare Workers, D1 (SQLite), R2, Web Crypto (RS256), Vitest, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-11-social-app-design.md`

**Linear:** Tasks 1 and 2 are HIM-214 (one PR). Tasks 3 to 5 are HIM-215 (one PR, branched after HIM-214 merges).

## Global Constraints

- No em dashes in code, comments, docs or commit messages.
- No API keys or secrets in the client bundle; Google client ID is public and may appear in both.
- Every new behavior gets a failing test first (`test-driven-development`).
- Before each PR: `npm test` and `npm run typecheck` in `worker/`, `npm run build` and `npx oxlint` at the root.
- Existing `/parse` and `/branded` responses, limits and CORS stay byte-for-byte the same.
- PRs follow `.github/pull_request_template.md` and link their Linear issue.

## Review Focus

1. A JWT with `alg: none`, `HS256`, an unknown `kid` or a bad signature must be refused (Task 3 tests).
2. Google emails differ only in case ("Himani@Gmail.com" vs owner "himani@gmail.com"): owner match is case-insensitive (Task 5 test).
3. Two sign-ups racing on one invite code: only one user gets it (Task 2 test: `useInvite` is a single conditional UPDATE).
4. A stolen database row must not be a usable session: D1 stores only the SHA-256 of the session token (Task 4 test).
5. The dev sign-in stub must be unreachable unless `DEV_AUTH` is `"on"` AND the request host is `localhost` or `127.0.0.1` (Task 5 tests).

---

### Task 1: D1 test adapter and the first migration

**Files:**
- Create: `worker/migrations/0001_social.sql`
- Create: `worker/test/d1.ts`
- Test: `worker/test/schema.test.ts`

**Interfaces:**
- Produces: `testD1(): D1Database` in `worker/test/d1.ts`, an in-memory database with every file in `worker/migrations/` applied in name order. Supports `prepare().bind().first()/all()/run()` and `batch()`, which is all later tasks use.

**Schema (exact):**
- `users(id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL, face_key TEXT, created_at INTEGER NOT NULL)`
- `sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)`
- `invites(code TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, invitee_name TEXT NOT NULL, invitee_contact TEXT NOT NULL, used_by TEXT REFERENCES users(id) ON DELETE SET NULL, used_at INTEGER, created_at INTEGER NOT NULL)` (an invite is spent when `used_at` is set, so deleting the guest never reopens it)
- `friendships(user_a TEXT NOT NULL, user_b TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','accepted')), requested_by TEXT NOT NULL, created_at INTEGER NOT NULL, accepted_at INTEGER, PRIMARY KEY (user_a, user_b), CHECK (user_a < user_b), CHECK (requested_by IN (user_a, user_b)))`, both ids referencing `users(id) ON DELETE CASCADE`, with an index on `user_b`
- `recipes(id TEXT PRIMARY KEY, sender_id TEXT NOT NULL, recipient_id TEXT NOT NULL, title TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL)` with index on `(recipient_id, created_at)`; both user ids reference `users(id) ON DELETE CASCADE`
- `feed_items(id TEXT PRIMARY KEY, sender_id TEXT NOT NULL, title TEXT NOT NULL, recipient_count INTEGER NOT NULL, created_at INTEGER NOT NULL)` with index on `(sender_id, created_at)`; `sender_id` references `users(id) ON DELETE CASCADE`
- Times are Unix milliseconds. Ids are `crypto.randomUUID()`.

- [ ] **Step 1: Write the failing test** `schema.test.ts`: `it('applies the migrations and has every table')` asserts `sqlite_master` lists `users, sessions, invites, friendships, recipes, feed_items`; `it('refuses a friendship stored in the wrong order')` inserts two users then `('b','a',...)` and expects a throw; `it('deletes sessions with their user')` checks the cascade (adapter must run `PRAGMA foreign_keys = ON`).
- [ ] **Step 2: Run** `cd worker && npx vitest run test/schema.test.ts`. Expected: FAIL, `test/d1.ts` missing.
- [ ] **Step 3: Write** the migration and `testD1()`, wrapping `DatabaseSync` from `node:sqlite`. `first()` returns the row or `null`; `all()` returns `{ results }`; `run()` returns `{ meta: { changes } }`; `batch()` runs statements in one transaction.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): D1 schema for the social app and a local test adapter (HIM-214)`

### Task 2: Data-access module, bindings and deploy steps

**Files:**
- Create: `worker/src/social/db.ts`
- Modify: `worker/src/env.ts`, `worker/wrangler.jsonc`, `worker/test/helpers.ts`, `docs/deploy-worker.md`
- Test: `worker/test/db.test.ts`

**Interfaces:**
- Consumes: `testD1()` from Task 1.
- Produces, in `db.ts` (all take `db: D1Database` first):
  - `type User = { id: string; googleSub: string; email: string; name: string; faceKey: string | null; createdAt: number }`
  - `findUserByGoogleSub(db, sub: string): Promise<User | null>`
  - `findUserById(db, id: string): Promise<User | null>`
  - `createUser(db, u: { googleSub: string; email: string; name: string }, now: number): Promise<User>`
  - `findOpenInvite(db, code: string): Promise<{ code: string; ownerId: string } | null>` (only invites with `used_at IS NULL`)
  - `useInvite(db, code: string, userId: string, now: number): Promise<boolean>` (one `UPDATE ... WHERE code = ? AND used_at IS NULL`; true only when a row changed)
  - `requestFriendship(db, from: string, to: string, now: number): Promise<void>` (stores the pair sorted, status `pending`, `requested_by = from`; no-op if the pair exists)
- `Env` gains `DB: D1Database`, `MEDIA: R2Bucket`, `GOOGLE_CLIENT_ID: string`, `OWNER_EMAIL: string`, `APP_ORIGIN: string`, `DEV_AUTH?: string`. `testEnv()` sets `DB: testD1()` lazily only when asked, so existing tests keep `untouchable`.
- `wrangler.jsonc`: `d1_databases` (`binding: "DB"`, `database_name: "breakfast-equation"`, `migrations_dir: "migrations"`, `database_id` placeholder with a comment), `r2_buckets` (`binding: "MEDIA"`, `bucket_name: "breakfast-equation-media"`), vars `GOOGLE_CLIENT_ID` (placeholder) and `APP_ORIGIN`; `OWNER_EMAIL` is a secret (`wrangler secret put`), never committed, because the repo is public (`https://iamhimanishah.github.io` until the domain exists). `DEV_AUTH` is never set here; only `.dev.vars` (gitignored) may set it.

- [ ] **Step 1: Write failing tests** in `db.test.ts`: create then find by sub and by id; `findOpenInvite` returns null for a used invite; `useInvite` returns true once and false for the second caller on the same code (Review Focus 3); `requestFriendship('b','a')` stores `user_a='a', user_b='b', requested_by='b'` and a second call changes nothing.
- [ ] **Step 2: Run** `npx vitest run test/db.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** `db.ts` and the env, wrangler and helper changes.
- [ ] **Step 4: Run** `npm test && npm run typecheck` in `worker/`. Expected: PASS, including all existing tests.
- [ ] **Step 5: Update** `docs/deploy-worker.md` with a new section: create the D1 database (`npx wrangler d1 create breakfast-equation`), paste its id into `wrangler.jsonc`, apply migrations (`npx wrangler d1 migrations apply breakfast-equation --remote`), create the R2 bucket (`npx wrangler r2 bucket create breakfast-equation-media`). Plain steps, no em dashes.
- [ ] **Step 6: Commit** `feat(worker): data access, D1 and R2 bindings, deploy steps (HIM-214)`, then open the HIM-214 PR and run `/review-loop`.

### Task 3: Google ID token verification

**Files:**
- Create: `worker/src/social/google.ts`
- Test: `worker/test/google.test.ts`, fixture keys generated in the test with `crypto.subtle.generateKey` (RSASSA-PKCS1-v1_5, SHA-256)

**Interfaces:**
- Produces: `verifyGoogleIdToken(token: string, clientId: string, now: number, getKeys: () => Promise<JsonWebKey[]>): Promise<{ sub: string; email: string; name: string } | null>`, and `googleKeys(): Promise<JsonWebKey[]>` which fetches `https://www.googleapis.com/oauth2/v3/certs` and caches it in memory for the `max-age` the response gives.
- Accepts only: `alg` `RS256`, a `kid` present in the keys, valid signature, `iss` `accounts.google.com` or `https://accounts.google.com`, `aud === clientId`, `exp` after `now` and `iat` no later than `now + 60 s`, `email_verified === true`. `name` falls back to the part of the email before `@`.

- [ ] **Step 1: Write failing tests:** accepts a correctly signed token; returns null for each of: expired, wrong `aud`, wrong `iss`, `alg: none`, `alg: HS256`, unknown `kid`, tampered payload, `email_verified: false`, malformed (not three parts) (Review Focus 1).
- [ ] **Step 2: Run** `npx vitest run test/google.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with `crypto.subtle.importKey('jwk', ...)` and `crypto.subtle.verify`; never throw on bad input, return null.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): verify Google ID tokens (HIM-215)`

### Task 4: Sessions and cookies

**Files:**
- Create: `worker/src/social/session.ts`
- Test: `worker/test/session.test.ts`

**Interfaces:**
- Consumes: `db.ts` from Task 2.
- Produces:
  - `SESSION_COOKIE = 'be_session'`, `SESSION_DAYS = 30`
  - `startSession(db, userId: string, now: number): Promise<string>` returns the raw token (32 random bytes, base64url); stores only its SHA-256 hex (Review Focus 4).
  - `readSession(db, cookieHeader: string | null, now: number): Promise<User | null>`: valid and unexpired returns the user and slides `expires_at` to `now + 30 days` when less than 29 days remain.
  - `endSession(db, cookieHeader: string | null): Promise<void>`
  - `sessionCookie(token: string, secure: boolean): string` and `clearCookie(secure: boolean): string`: `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`, `Secure` when `secure`. No `Domain` attribute for now (host-only), which works on any single domain.

- [ ] **Step 1: Write failing tests:** the token is not stored in D1 (query `sessions` and assert no column equals it); expired session reads as null; reading slides expiry; `endSession` removes the row; cookie strings match exactly.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): database sessions with hashed tokens (HIM-215)`

### Task 5: The `/api` routes and wiring

**Files:**
- Create: `worker/src/social/api.ts`
- Modify: `worker/src/index.ts` (route `/api/*` first), `docs/deploy-worker.md`, `worker/.gitignore` (add `.dev.vars` if missing)
- Test: `worker/test/api.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 4.
- Produces: `handleApi(req: Request, env: Env, now?: number, getKeys?: () => Promise<JsonWebKey[]>): Promise<Response>`. Routes:
  - `POST /api/session` body `{ credential: string, invite?: string }`. Valid token and existing user: sign in. New user: allowed only if `OWNER_EMAIL` is set and `email.toLowerCase() === OWNER_EMAIL.toLowerCase()` (Review Focus 2) or `invite` is open; with an invite, `createUser`, `useInvite` (if it returns false, delete the new user and refuse), then `requestFriendship(newUser, inviteOwner)`. An existing user opening an invite is just signed in (no self-request, which the table forbids). Refusal: `403 { error: 'invite_needed', message: 'You need an invite from a friend to join.' }`. Bad token: `401 { error: 'bad_token' }`. Success: `200 { user: { id, name, faceKey } }` plus `Set-Cookie`.
  - `GET /api/me`: `200 { user }` or `401 { error: 'signed_out' }`.
  - `DELETE /api/session`: clears the cookie, `204`.
  - `POST /api/dev-session` body `{ email, name }`: only when `env.DEV_AUTH === 'on'` and the request URL host is `localhost` or `127.0.0.1`; otherwise `404` (Review Focus 5). Same owner and invite rules, no Google token.
  - Any other `/api/*` path: `404`.
- CORS for `/api/*`: only `APP_ORIGIN` (plus `http://localhost:5173` when `DEV_AUTH` is on), with `Access-Control-Allow-Credentials: true`, methods `GET, POST, DELETE`. Every non-GET request whose `Origin` is not allowed gets `403` before any database work.
- `Secure` cookie flag: on unless the host is `localhost` or `127.0.0.1`.

- [ ] **Step 1: Write failing tests** with `testD1()` and fake keys from Task 3: owner first sign-in creates the user (owner email in different case); stranger without invite gets 403 `invite_needed`; stranger with an open invite joins and a pending friendship to the inviter exists; the same invite reused by a second stranger gets 403; returning user signs in; `/api/me` with and without the cookie; sign out clears; POST with a foreign `Origin` gets 403; dev route is 404 in production config, 404 on a non-localhost host with `DEV_AUTH=on`, and works on localhost with `DEV_AUTH=on`; `POST /parse` still behaves as before (one existing-route smoke test).
- [ ] **Step 2: Run** `npx vitest run test/api.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `api.ts` and the `index.ts` branch: `if (new URL(req.url).pathname.startsWith('/api/')) return handleApi(req, env)` before the existing CORS check.
- [ ] **Step 4: Run** `npm test && npm run typecheck` in `worker/`, then `npm run build && npx oxlint` at the root. Expected: all pass.
- [ ] **Step 5: Update** `docs/deploy-worker.md`: create a Google OAuth client (Web application) in Google Cloud Console, authorized JavaScript origins (the site origin, and `http://localhost:5173` for local work), put its client ID in `GOOGLE_CLIENT_ID`; for local work create `worker/.dev.vars` with `DEV_AUTH=on` and `OWNER_EMAIL=<your email>`. Note that real sign-in across `github.io` and `workers.dev` waits for the custom domain (S7).
- [ ] **Step 6: Commit** `feat(worker): /api session routes, invite-only sign-up, dev sign-in (HIM-215)`, open the HIM-215 PR and run `/review-loop`.
