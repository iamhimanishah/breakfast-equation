import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index.ts'
import type { Env } from '../src/env.ts'
import { handleApi } from '../src/social/api.ts'
import { acceptRequest, createUser, type User } from '../src/social/db.ts'
import { SESSION_COOKIE, SESSION_DAYS, startSession } from '../src/social/session.ts'
import { testD1 } from './d1.ts'
import { googleSigner } from './google-token.ts'
import { bytes, fakeR2, JPEG, MOV, MP4, PAGES, PNG, post, requestFriendship, TestFixedLengthStream, testEnv, WEBM, WEBP } from './helpers.ts'

const DAY = 86_400_000
const NOW = 1_800_000_000_000
const NOW_S = NOW / 1000
const WORKER = 'https://worker.example'
const LOCAL = 'http://localhost:8787'
const VITE = 'http://localhost:5173'

let keys: JsonWebKey[]
let signRaw: (header: string, payload: string) => Promise<string>

beforeAll(async () => {
  ;({ keys, signRaw } = await googleSigner())
  // Media uploads with a Content-Length stream into R2 through the Workers FixedLengthStream.
  vi.stubGlobal('FixedLengthStream', TestFixedLengthStream)
})

/** A Google ID token for the test client that verifies against `keys` at NOW. */
const token = (claims: { sub: string; email: string; name?: string }) =>
  signRaw(
    JSON.stringify({ alg: 'RS256', kid: 'key-1', typ: 'JWT' }),
    JSON.stringify({ iss: 'https://accounts.google.com', aud: 'test-client', email_verified: true, iat: NOW_S - 10, exp: NOW_S + 3600, ...claims }),
  )

type Call = { body?: unknown; origin?: string | null; cookie?: string; base?: string }

function request(method: string, path: string, { body, origin = PAGES, cookie, base = WORKER }: Call = {}): Request {
  const headers: Record<string, string> = {}
  if (origin) headers.Origin = origin
  if (cookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return new Request(`${base}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
}

let db: D1Database
let media: ReturnType<typeof fakeR2>
let env: Env

beforeEach(() => {
  db = testD1()
  media = fakeR2()
  env = testEnv({ DB: db, MEDIA: media as unknown as Env['MEDIA'] })
  // Every request writes a log line; keep test output quiet. Tests that read the lines spy again.
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

const call = (method: string, path: string, opts: Call = {}, e: Env = env, getKeys = async () => keys) =>
  handleApi(request(method, path, opts), e, NOW, getKeys)

const signIn = async (claims: { sub: string; email: string; name?: string }, invite?: string, e: Env = env) =>
  call('POST', '/api/session', { body: { credential: await token(claims), ...(invite ? { invite } : {}) } }, e)

/** The cookie pair a browser would send back, from a Set-Cookie header. */
const cookieFrom = (res: Response) => res.headers.get('Set-Cookie')!.split(';')[0]!

const count = async (table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n

/** An invite made at `createdAt`, valid for 14 days from then. */
async function addInvite(code: string, ownerId: string, createdAt = NOW) {
  await db
    .prepare('INSERT INTO invites (code, owner_id, invitee_name, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(code, ownerId, 'Friend', createdAt, createdAt + 14 * DAY)
    .run()
}

async function owner(): Promise<User> {
  return createUser(db, { googleSub: 'g-owner', email: 'owner@example.com', name: 'Owner' }, NOW)
}

/** Holds the first two account lookups until both have read, so two first sign-ins both see no account. */
function bothLookFirst(db: D1Database): D1Database {
  let lookups = 0
  let release = () => {}
  const bothRead = new Promise<void>((resolve) => (release = resolve))
  return new Proxy(db, {
    get(target, prop) {
      if (prop !== 'prepare') return Reflect.get(target, prop)
      return (sql: string) => {
        if (!sql.includes('WHERE google_sub')) return target.prepare(sql)
        return {
          bind: (...values: unknown[]) => ({
            first: async () => {
              const row = await target.prepare(sql).bind(...values).first()
              if (++lookups <= 2) {
                if (lookups === 2) release()
                await bothRead
              }
              return row
            },
          }),
        }
      }
    },
  })
}

const INVITE_NEEDED = { error: 'invite_needed', message: 'You need an invite from a friend to join.' }

describe('POST /api/session', () => {
  afterEach(() => vi.restoreAllMocks())

  it('creates the owner on first sign-in, whatever the email case, and returns only their own public fields', async () => {
    const res = await signIn({ sub: 'g-1', email: 'Owner@Example.COM', name: 'Himani' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { user: Record<string, unknown> }
    expect(Object.keys(body)).toEqual(['user'])
    expect(Object.keys(body.user).sort()).toEqual(['faceKey', 'friendsCount', 'id', 'name', 'onboarded', 'requestCount'])
    expect(body.user).toMatchObject({ name: 'Himani', faceKey: null, onboarded: false, friendsCount: 0, requestCount: 0 })
    expect(JSON.stringify(body)).not.toMatch(/example|g-1/i)
    const cookie = res.headers.get('Set-Cookie')!
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}; Secure$`))
    expect(await count('users')).toBe(1)
    expect(await count('sessions')).toBe(1)
  })

  it.each([
    ['empty', ''],
    ['unset', undefined],
  ])('lets nobody in as owner when OWNER_EMAIL is %s', async (_name, value) => {
    const e = testEnv({ DB: db, OWNER_EMAIL: value as string })
    const res = await signIn({ sub: 'g-1', email: 'owner@example.com' }, undefined, e)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
    expect(await count('users')).toBe(0)
  })

  it('refuses a stranger with no invite or an unknown one', async () => {
    for (const invite of [undefined, 'no-such-code']) {
      const res = await signIn({ sub: 'g-2', email: 'stranger@example.com' }, invite)
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual(INVITE_NEEDED)
      expect(res.headers.get('Set-Cookie')).toBeNull()
    }
    expect(await count('users')).toBe(0)
  })

  it('lets a stranger with an open invite join, spends the invite and asks the inviter to be friends', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    const res = await signIn({ sub: 'g-2', email: 'maya@example.com', name: 'Maya' }, 'code-1')
    expect(res.status).toBe(200)
    const { user } = (await res.json()) as { user: { id: string } }
    const invite = await db.prepare('SELECT used_by, used_at FROM invites WHERE code = ?').bind('code-1').first()
    expect(invite).toEqual({ used_by: user.id, used_at: NOW })
    const friendship = await db.prepare('SELECT * FROM friendships').first<Record<string, unknown>>()
    expect(friendship).toMatchObject({ status: 'pending', requested_by: user.id })
    expect([friendship!.user_a, friendship!.user_b].sort()).toEqual([inviter.id, user.id].sort())
  })

  it('refuses a second stranger on a spent invite', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    expect((await signIn({ sub: 'g-2', email: 'maya@example.com' }, 'code-1')).status).toBe(200)
    const res = await signIn({ sub: 'g-3', email: 'leo@example.com' }, 'code-1')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
    expect(await count('users')).toBe(2)
  })

  it('refuses an expired invite with its own message and creates nothing', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id, NOW - 14 * DAY)
    const res = await signIn({ sub: 'g-2', email: 'maya@example.com', name: 'Maya' }, 'code-1')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'invite_expired', message: 'This invite has expired. Ask your friend for a new link.' })
    expect(res.headers.get('Set-Cookie')).toBeNull()
    expect(await count('users')).toBe(1)
    expect(await count('friendships')).toBe(0)
    expect(await db.prepare('SELECT used_at FROM invites').first()).toEqual({ used_at: null })
  })

  it('makes exactly one account when two strangers use one invite at once', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    const both = await Promise.all([
      signIn({ sub: 'g-2', email: 'maya@example.com' }, 'code-1'),
      signIn({ sub: 'g-3', email: 'leo@example.com' }, 'code-1'),
    ])
    expect(both.map((res) => res.status).sort()).toEqual([200, 403])
    expect(await both.find((res) => res.status === 403)!.json()).toEqual(INVITE_NEEDED)
    expect(await count('users')).toBe(2)
    expect(await count('friendships')).toBe(1)
  })

  it('cleans the Google name of a new user', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    const invited = await signIn({ sub: 'g-2', email: 'maya@example.com', name: `Ma\u202Eya ${'x'.repeat(60)}` }, 'code-1')
    expect(await invited.json()).toMatchObject({ user: { name: `Maya ${'x'.repeat(35)}` } })
    await db.prepare('DELETE FROM users WHERE id = ?').bind(inviter.id).run()
    const first = await signIn({ sub: 'g-1', email: 'owner@example.com', name: '\u200B' })
    expect(await first.json()).toMatchObject({ user: { name: 'Friend' } })
  })

  it('signs a returning user in to the same account', async () => {
    const first = (await (await signIn({ sub: 'g-1', email: 'owner@example.com' })).json()) as { user: { id: string } }
    const res = await signIn({ sub: 'g-1', email: 'owner@example.com' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(first)
    expect(await count('users')).toBe(1)
  })

  it("deletes that user's expired sessions and keeps live ones", async () => {
    const me = await owner()
    const other = await createUser(db, { googleSub: 'g-2', email: 'maya@example.com', name: 'Maya' }, NOW)
    await startSession(db, me.id, NOW - SESSION_DAYS * DAY) // expires exactly at NOW
    await startSession(db, me.id, NOW - DAY) // still live
    await startSession(db, other.id, NOW - 40 * DAY) // expired, but not this user's
    expect((await signIn({ sub: 'g-owner', email: 'owner@example.com' })).status).toBe(200)
    const rows = await db.prepare('SELECT user_id AS userId, expires_at AS expiresAt FROM sessions ORDER BY expires_at').all()
    expect(rows.results).toEqual([
      { userId: other.id, expiresAt: NOW - 10 * DAY },
      { userId: me.id, expiresAt: NOW + 29 * DAY },
      { userId: me.id, expiresAt: NOW + SESSION_DAYS * DAY },
    ])
  })

  it('signs both in when the owner signs in twice at once', async () => {
    const claims = { sub: 'g-1', email: 'owner@example.com' }
    const e = testEnv({ DB: bothLookFirst(db) })
    const both = await Promise.all([signIn(claims, undefined, e), signIn(claims, undefined, e)])
    expect(both.map((res) => res.status)).toEqual([200, 200])
    const [a, b] = await Promise.all(both.map((res) => res.json()))
    expect(a).toEqual(b)
    expect(await count('users')).toBe(1)
    expect(await count('sessions')).toBe(2)
  })

  it('signs both in when an invited account signs in twice at once, asking the inviter once', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    const claims = { sub: 'g-2', email: 'maya@example.com' }
    const e = testEnv({ DB: bothLookFirst(db) })
    const both = await Promise.all([signIn(claims, 'code-1', e), signIn(claims, 'code-1', e)])
    expect(both.map((res) => res.status)).toEqual([200, 200])
    expect(await count('users')).toBe(2)
    expect(await count('friendships')).toBe(1)
  })

  it('signs both in when one account opens two invites at once, spending only one', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    await addInvite('code-2', inviter.id)
    const claims = { sub: 'g-2', email: 'maya@example.com' }
    const e = testEnv({ DB: bothLookFirst(db) })
    const both = await Promise.all([signIn(claims, 'code-1', e), signIn(claims, 'code-2', e)])
    expect(both.map((res) => res.status)).toEqual([200, 200])
    const [a, b] = await Promise.all(both.map((res) => res.json()))
    expect(a).toEqual(b)
    expect(await count('users')).toBe(2)
    expect(await count('friendships')).toBe(1)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM invites WHERE used_at IS NULL').first()).toEqual({ n: 1 })
  })

  it('signs in the account that spent the invite between the two reads', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    // The first account lookup runs before the other request has created the user and spent the invite.
    await createUser(db, { googleSub: 'g-2', email: 'maya@example.com', name: 'Maya' }, NOW)
    await db.prepare('UPDATE invites SET used_at = ?').bind(NOW).run()
    let lookups = 0
    const late = new Proxy(db, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop)
        return (sql: string) => target.prepare(sql.includes('WHERE google_sub') && lookups++ === 0 ? `${sql} AND 0` : sql)
      },
    })
    const res = await signIn({ sub: 'g-2', email: 'maya@example.com' }, 'code-1', testEnv({ DB: late }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: { name: 'Maya' } })
  })

  it('logs a Google key fetch failure without the token', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const credential = await token({ sub: 'g-1', email: 'owner@example.com' })
    await call('POST', '/api/session', { body: { credential } }, env, async () => {
      throw new Error('Google certs request failed: 500')
    })
    expect(error).toHaveBeenCalledOnce()
    const logged = error.mock.calls[0]!.map(String).join(' ')
    expect(logged).toContain('Google certs request failed: 500')
    for (const part of credential.split('.')) expect(logged).not.toContain(part)
  })

  it('answers 401 for a token that does not verify', async () => {
    const res = await call('POST', '/api/session', { body: { credential: 'not.a.token' } })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'bad_token' })
  })

  it('answers 503 when Google keys cannot be fetched', async () => {
    const res = await call('POST', '/api/session', { body: { credential: await token({ sub: 'g-1', email: 'owner@example.com' }) } }, env, async () => {
      throw new Error('Google certs request failed: 500')
    })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'unavailable', message: 'Sign-in is unavailable right now. Try again in a minute.' })
  })

  it.each([
    ['no body', undefined],
    ['not JSON', 'nope'],
    ['no credential', {}],
    ['a non-string credential', { credential: 7 }],
    ['a non-string invite', { credential: 'a.b.c', invite: 7 }],
  ])('answers 400 for %s', async (_name, body) => {
    const res = await call('POST', '/api/session', { body })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_request' })
  })
})

describe('GET /api/me', () => {
  it('returns the user and sends the cookie again so it slides with the session', async () => {
    const signedIn = await signIn({ sub: 'g-1', email: 'owner@example.com', name: 'Himani' })
    const cookie = cookieFrom(signedIn)
    const { user } = (await signedIn.json()) as { user: { id: string } }
    const later = NOW + 2 * DAY
    const res = await handleApi(request('GET', '/api/me', { cookie }), env, later, async () => keys)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ user: { id: user.id, name: 'Himani', faceKey: null, onboarded: false, friendsCount: 0, requestCount: 0 } })
    expect(res.headers.get('Set-Cookie')).toBe(`${cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}; Secure`)
    expect(await db.prepare('SELECT expires_at AS e FROM sessions').first()).toEqual({ e: later + SESSION_DAYS * DAY })
  })

  it('answers 401 without a cookie and sets none', async () => {
    const res = await call('GET', '/api/me')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(res.headers.get('Set-Cookie')).toBeNull()
  })

  it('answers 401 to a stale cookie and clears it', async () => {
    const res = await call('GET', '/api/me', { cookie: `${SESSION_COOKIE}=nope` })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(res.headers.get('Set-Cookie')).toBe(`${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure`)
  })

  it('works without an Origin header, as a same-site GET may send none', async () => {
    const res = await call('GET', '/api/me', { origin: null })
    expect(res.status).toBe(401)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})

describe('DELETE /api/session', () => {
  it('ends the session and clears the cookie', async () => {
    const cookie = cookieFrom(await signIn({ sub: 'g-1', email: 'owner@example.com' }))
    const res = await call('DELETE', '/api/session', { cookie })
    expect(res.status).toBe(204)
    expect(res.headers.get('Set-Cookie')).toBe(`${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure`)
    expect(await count('sessions')).toBe(0)
    expect((await call('GET', '/api/me', { cookie })).status).toBe(401)
  })
})

describe('origins', () => {
  it.each([
    ['POST', '/api/session', 'https://evil.example'],
    ['POST', '/api/session', null],
    ['DELETE', '/api/session', 'https://evil.example'],
    ['POST', '/api/dev-session', VITE],
    ['POST', '/api/me/name', 'https://evil.example'],
    ['POST', '/api/me/onboarded', 'https://evil.example'],
    ['POST', '/api/me/face', 'https://evil.example'],
    ['DELETE', '/api/me/face', 'https://evil.example'],
    ['POST', '/api/me/face', null],
    ['POST', '/api/invites', 'https://evil.example'],
    ['DELETE', `/api/invites/${'c'.repeat(22)}`, 'https://evil.example'],
    ['POST', '/api/friends/00000000-0000-0000-0000-000000000000/accept', 'https://evil.example'],
    ['DELETE', '/api/friends/00000000-0000-0000-0000-000000000000', null],
    ['POST', '/api/breakdown', 'https://evil.example'],
    ['POST', '/api/breakdown', null],
    ['POST', '/api/media', 'https://evil.example'],
    ['POST', '/api/media', null],
    ['DELETE', '/api/media/00000000-0000-0000-0000-000000000000', 'https://evil.example'],
    ['DELETE', '/api/media/00000000-0000-0000-0000-000000000000', null],
    ['POST', '/api/recipes', 'https://evil.example'],
    ['POST', '/api/recipes', null],
  ])('refuses %s %s from origin %s before touching the database', async (method, path, origin) => {
    // testEnv's default DB and MEDIA throw if used.
    const res = await call(method, path, { origin, body: { credential: 'a.b.c' } }, testEnv({ DEV_AUTH: undefined }))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: 'forbidden' })
  })

  it('gives the app origin credentialed CORS headers', async () => {
    const res = await call('GET', '/api/me')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true')
    expect(res.headers.get('Vary')).toBe('Origin')
  })

  it('answers a preflight from an allowed origin', async () => {
    const res = await call('OPTIONS', '/api/session', {}, testEnv())
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true')
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, DELETE')
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type')
  })

  it('allows the Vite dev origin only when DEV_AUTH is on', async () => {
    const off = await call('GET', '/api/me', { origin: VITE })
    expect(off.headers.get('Access-Control-Allow-Origin')).toBeNull()
    const on = await call('GET', '/api/me', { origin: VITE }, testEnv({ DB: db, DEV_AUTH: 'on' }))
    expect(on.headers.get('Access-Control-Allow-Origin')).toBe(VITE)
  })
})

describe('POST /api/dev-session', () => {
  const dev = testEnv({ DEV_AUTH: 'on' })

  it('is not found in production config, even on localhost', async () => {
    const res = await call('POST', '/api/dev-session', { base: LOCAL, origin: VITE, body: { email: 'owner@example.com', name: 'O' } }, testEnv({ DEV_AUTH: undefined, APP_ORIGIN: VITE }))
    expect(res.status).toBe(404)
  })

  it('is not found on a host other than localhost, even with DEV_AUTH on', async () => {
    const res = await call('POST', '/api/dev-session', { body: { email: 'owner@example.com', name: 'O' } }, dev)
    expect(res.status).toBe(404)
  })

  it('signs the owner in on localhost with DEV_AUTH on, without Secure, as dev:<email>', async () => {
    const e = testEnv({ DB: db, DEV_AUTH: 'on' })
    for (const base of [LOCAL, 'http://127.0.0.1:8787']) {
      const res = await call('POST', '/api/dev-session', { base, origin: VITE, body: { email: 'Owner@Example.com', name: 'Himani' } }, e)
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ user: { name: 'Himani', faceKey: null } })
      expect(res.headers.get('Set-Cookie')).not.toMatch(/Secure/)
    }
    expect(await db.prepare('SELECT google_sub AS sub, email FROM users').all()).toMatchObject({
      results: [{ sub: 'dev:owner@example.com', email: 'Owner@Example.com' }],
    })
  })

  it('applies the invite rule to strangers', async () => {
    const e = testEnv({ DB: db, DEV_AUTH: 'on' })
    const res = await call('POST', '/api/dev-session', { base: LOCAL, origin: VITE, body: { email: 'leo@example.com', name: 'Leo' } }, e)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    const joined = await call('POST', '/api/dev-session', { base: LOCAL, origin: VITE, body: { email: 'leo@example.com', name: 'Leo', invite: 'code-1' } }, e)
    expect(joined.status).toBe(200)
    expect(await count('friendships')).toBe(1)
  })

  it.each([{}, { email: 'no-at-sign', name: 'X' }, { email: 'a@example.com', name: '' }, { email: 'a@example.com', name: 7 }])(
    'answers 400 for %j',
    async (body) => {
      const res = await call('POST', '/api/dev-session', { base: LOCAL, origin: VITE, body }, testEnv({ DB: db, DEV_AUTH: 'on' }))
      expect(res.status).toBe(400)
    },
  )
})

describe('routing', () => {
  it.each([
    ['GET', '/api/nope'],
    ['GET', '/api/session'],
    ['POST', '/api/me'],
  ])('answers 404 for %s %s', async (method, path) => {
    const res = await call(method, path, { body: method === 'POST' ? {} : undefined })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('sends /api/* to the API before the old origin check', async () => {
    const res = await worker.fetch(request('GET', '/api/me', { origin: null }), env)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
  })

  it('still answers POST /parse as before', async () => {
    const res = await worker.fetch(post('/parse', { line: '' }), testEnv())
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_request', message: 'Send a line as text.' })
    const foreign = await worker.fetch(post('/parse', { line: 'oats' }, 'https://evil.example'), testEnv())
    expect(foreign.status).toBe(403)
  })
})

describe('failures and logs', () => {
  afterEach(() => vi.restoreAllMocks())

  it('answers a readable 500 with CORS headers when the database throws', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    // testEnv's default DB throws if used.
    const res = await call('GET', '/api/me', { cookie: `${SESSION_COOKIE}=abc` }, testEnv())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server' })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true')
    expect(res.headers.get('Vary')).toBe('Origin')
  })

  it('writes one log line per request with no email, name, token or cookie', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const credential = await token({ sub: 'g-1', email: 'owner@example.com', name: 'Himani' })
    const res = await call('POST', '/api/session', { body: { credential } })
    await call('GET', '/api/me', { cookie: cookieFrom(res) })
    await call('DELETE', '/api/session', { origin: 'https://evil.example' })
    const lines = log.mock.calls.map(([line]) => JSON.parse(line as string) as Record<string, unknown>)
    expect(lines).toEqual([
      { method: 'POST', path: '/api/session', status: 200, ms: expect.any(Number) },
      { method: 'GET', path: '/api/me', status: 200, ms: expect.any(Number) },
      { method: 'DELETE', path: '/api/session', status: 403, ms: expect.any(Number) },
    ])
  })

  it('says why in the log line of a 500', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await call('GET', '/api/me', { cookie: `${SESSION_COOKIE}=abc` }, testEnv())
    expect(JSON.parse(log.mock.calls[0]![0] as string)).toMatchObject({ status: 500, why: expect.stringMatching(/^Error: /) })
  })
})

const MAX_FACE = 262_144
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const addUser = (sub: string, name = sub) => createUser(db, { googleSub: sub, email: `${sub}@example.com`, name }, NOW)
const cookieFor = async (user: User) => `${SESSION_COOKIE}=${await startSession(db, user.id, NOW)}`
const row = (id: string) =>
  db.prepare('SELECT name, face_key AS faceKey, onboarded_at AS onboardedAt FROM users WHERE id = ?').bind(id).first<{ name: string; faceKey: string | null; onboardedAt: number | null }>()

async function befriend(a: User, b: User, status: 'pending' | 'accepted') {
  await requestFriendship(db, a.id, b.id, NOW)
  await db.prepare('UPDATE friendships SET status = ?').bind(status).run()
}

/** A raw image upload, as the app sends it. */
function upload(cookie: string | undefined, data: BodyInit, type = 'image/png', e: Env = env, headers: Record<string, string> = {}) {
  const init: RequestInit & { duplex?: 'half' } = {
    method: 'POST',
    headers: { Origin: PAGES, 'Content-Type': type, ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: data,
    duplex: 'half',
  }
  return handleApi(new Request(`${WORKER}/api/me/face`, init), e, NOW)
}

/** A PNG signature padded with zeros to `size` bytes. */
function pngOf(size: number): Uint8Array {
  const data = new Uint8Array(size)
  data.set(PNG)
  return data
}

describe('POST /api/me/name', () => {
  it('trims and saves a 40-character name and returns the signed-in user', async () => {
    const me = await addUser('g-1', 'Old')
    const name = 'M'.repeat(40)
    const res = await call('POST', '/api/me/name', { cookie: await cookieFor(me), body: { name: `  ${name}  ` } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ user: { id: me.id, name, faceKey: null, onboarded: false, friendsCount: 0, requestCount: 0 } })
    expect((await row(me.id))!.name).toBe(name)
  })

  it.each([
    ['41 characters', 'M'.repeat(41)],
    ['blank', '   '],
    ['empty', ''],
    ['not a string', 7],
    ['missing', undefined],
    ['with a newline', 'Ma\nya'],
    ['with a right-to-left override', 'Maya\u202Egnp.exe'],
    ['with a bidi isolate', '\u2066Maya\u2069'],
    ['with a left-to-right mark', 'Maya\u200E'],
    ['with a right-to-left mark', '\u200FMaya'],
    ['with an Arabic letter mark', 'Ma\u061Cya'],
    ['only zero-width spaces', '\u200B\u200B'],
    ['only zero-width characters and a space', '\u200D \u2060'],
  ])('answers 400 bad_name for a name that is %s and keeps the old one', async (_why, name) => {
    const me = await addUser('g-1', 'Old')
    const res = await call('POST', '/api/me/name', { cookie: await cookieFor(me), body: { name } })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_name' })
    expect((await row(me.id))!.name).toBe('Old')
  })

  it('answers 401 when signed out', async () => {
    const res = await call('POST', '/api/me/name', { body: { name: 'Maya' } })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
  })
})

describe('POST /api/me/onboarded', () => {
  it('answers 400 bad_name for a name with nothing visible', async () => {
    const me = await addUser('g-1')
    const res = await call('POST', '/api/me/onboarded', { cookie: await cookieFor(me), body: { name: '\u200B\u200B' } })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_name' })
    expect((await row(me.id))!.onboardedAt).toBeNull()
  })

  it('accepts a name with an inner zero-width non-joiner unchanged', async () => {
    const me = await addUser('g-1')
    const name = '\u0639\u0644\u06CC\u200C\u0631\u0636\u0627'
    const res = await call('POST', '/api/me/onboarded', { cookie: await cookieFor(me), body: { name } })
    expect(res.status).toBe(200)
    expect((await row(me.id))!.name).toBe(name)
  })

  it('saves the name, marks the user onboarded, and /api/me then says so', async () => {
    const me = await addUser('g-1', 'Google Name')
    const cookie = await cookieFor(me)
    const res = await call('POST', '/api/me/onboarded', { cookie, body: { name: ' Maya ' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ user: { id: me.id, name: 'Maya', faceKey: null, onboarded: true, friendsCount: 0, requestCount: 0 } })
    expect(await row(me.id)).toEqual({ name: 'Maya', faceKey: null, onboardedAt: NOW })
    const after = await call('GET', '/api/me', { cookie })
    expect(await after.json()).toMatchObject({ user: { name: 'Maya', onboarded: true } })
  })

  it('answers 400 bad_name and leaves the user not onboarded', async () => {
    const me = await addUser('g-1')
    const res = await call('POST', '/api/me/onboarded', { cookie: await cookieFor(me), body: { name: '' } })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_name' })
    expect((await row(me.id))!.onboardedAt).toBeNull()
  })

  it('answers 401 when signed out', async () => {
    expect((await call('POST', '/api/me/onboarded', { body: { name: 'Maya' } })).status).toBe(401)
  })
})

describe('GET /api/me counts', () => {
  it('reports accepted friends only, and whether the user is onboarded', async () => {
    const me = await addUser('g-1')
    await befriend(me, await addUser('g-2'), 'accepted')
    await requestFriendship(db, me.id, (await addUser('g-3')).id, NOW)
    const res = await call('GET', '/api/me', { cookie: await cookieFor(me) })
    expect(await res.json()).toEqual({ user: { id: me.id, name: 'g-1', faceKey: null, onboarded: false, friendsCount: 1, requestCount: 0 } })
  })
})

describe('POST /api/me/face', () => {
  it('saves a PNG under faces/<id>/<uuid> and exposes only the uuid', async () => {
    const me = await addUser('g-1')
    const res = await upload(await cookieFor(me), PNG)
    expect(res.status).toBe(200)
    const text = await res.text()
    const { user } = JSON.parse(text) as { user: { faceKey: string } }
    expect(user.faceKey).toMatch(UUID)
    const key = `faces/${me.id}/${user.faceKey}`
    expect([...media.objects.keys()]).toEqual([key])
    expect(media.objects.get(key)).toEqual({ data: PNG, contentType: 'image/png' })
    expect((await row(me.id))!.faceKey).toBe(key)
    expect(text).not.toContain('faces/')
    expect(text).not.toContain('example.com')
  })

  it('accepts a WebP and stores its type', async () => {
    const me = await addUser('g-1')
    const res = await upload(await cookieFor(me), WEBP, 'image/webp')
    expect(res.status).toBe(200)
    expect([...media.objects.values()]).toEqual([{ data: WEBP, contentType: 'image/webp' }])
  })

  it('accepts exactly 256 KB', async () => {
    const me = await addUser('g-1')
    expect((await upload(await cookieFor(me), pngOf(MAX_FACE))).status).toBe(200)
  })

  it('deletes the old object when a second face replaces it', async () => {
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    await upload(cookie, PNG)
    const res = await upload(cookie, WEBP, 'image/webp')
    const { user } = (await res.json()) as { user: { faceKey: string } }
    expect([...media.objects.keys()]).toEqual([`faces/${me.id}/${user.faceKey}`])
  })

  it.each([
    ['HTML sent as image/png', bytes('<!DOCTYPE html><script>alert(1)</script>'), 'image/png'],
    ['an SVG sent as image/png', bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png'],
    ['a JPEG sent as image/png', bytes([0xff, 0xd8, 0xff, 0xe0], 'JFIF'), 'image/png'],
    ['WebP bytes sent as image/png', WEBP, 'image/png'],
    ['a PNG sent as image/svg+xml', PNG, 'image/svg+xml'],
    ['a PNG sent as application/json', PNG, 'application/json'],
    ['an empty body', new Uint8Array(), 'image/png'],
  ])('answers 415 bad_image for %s and writes nothing', async (_why, data, type) => {
    const me = await addUser('g-1')
    const res = await upload(await cookieFor(me), data, type)
    expect(res.status).toBe(415)
    expect(await res.json()).toMatchObject({ error: 'bad_image' })
    expect(media.objects.size).toBe(0)
    expect((await row(me.id))!.faceKey).toBeNull()
  })

  it('answers 413 too_large for 262145 bytes with no Content-Length, and writes nothing', async () => {
    const me = await addUser('g-1')
    const req = new Request(`${WORKER}/api/me/face`, { method: 'POST', body: pngOf(MAX_FACE + 1) })
    expect(req.headers.get('Content-Length')).toBeNull()
    const res = await upload(await cookieFor(me), pngOf(MAX_FACE + 1))
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    expect(media.objects.size).toBe(0)
  })

  it('answers 413 from a Content-Length over 256 KB without reading the body', async () => {
    const me = await addUser('g-1')
    let pulled = false
    // highWaterMark 0: the stream pulls only when someone reads it.
    const body = new ReadableStream(
      {
        pull() {
          pulled = true
          throw new Error('body read')
        },
      },
      { highWaterMark: 0 },
    )
    const res = await upload(await cookieFor(me), body, 'image/png', env, { 'Content-Length': String(MAX_FACE + 1) })
    expect(res.status).toBe(413)
    expect(pulled).toBe(false)
    expect(media.objects.size).toBe(0)
  })

  it('stops at 256 KB when Content-Length says less than the body holds', async () => {
    const me = await addUser('g-1')
    const big = pngOf(MAX_FACE + 1)
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(big.slice(0, 200_000))
        controller.enqueue(big.slice(200_000))
        controller.close()
      },
    })
    const res = await upload(await cookieFor(me), body, 'image/png', env, { 'Content-Length': '100' })
    expect(res.status).toBe(413)
    expect(media.objects.size).toBe(0)
  })

  it("answers 500 and keeps the user's old face when R2 put throws", async () => {
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    await upload(cookie, PNG)
    const before = (await row(me.id))!.faceKey
    media.failPut = true
    const res = await upload(cookie, WEBP, 'image/webp')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server' })
    expect((await row(me.id))!.faceKey).toBe(before)
    expect([...media.objects.keys()]).toEqual([before])
  })

  it('removes the new object when saving its key fails', async () => {
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    await upload(cookie, PNG)
    const before = (await row(me.id))!.faceKey
    const failing = new Proxy(db, {
      get(target, prop) {
        if (prop === 'batch') return async () => Promise.reject(new Error('D1 batch failed'))
        return Reflect.get(target, prop)
      },
    })
    const res = await upload(cookie, WEBP, 'image/webp', testEnv({ DB: failing, MEDIA: media as unknown as Env['MEDIA'] }))
    expect(res.status).toBe(500)
    expect([...media.objects.keys()]).toEqual([before])
    expect((await row(me.id))!.faceKey).toBe(before)
  })

  it('still answers 200 when the old object cannot be deleted, and logs only the key prefix', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    await upload(cookie, PNG)
    const old = (await row(me.id))!.faceKey!
    media.failDelete = true
    const res = await upload(cookie, WEBP, 'image/webp')
    expect(res.status).toBe(200)
    expect(error).toHaveBeenCalledOnce()
    const logged = error.mock.calls[0]!.map(String).join(' ')
    expect(logged).toContain(`faces/${me.id}`)
    expect(logged).not.toContain(old)
    expect(logged).not.toContain('example.com')
  })

  it('answers 401 when signed out and writes nothing', async () => {
    const res = await upload(undefined, PNG)
    expect(res.status).toBe(401)
    expect(media.objects.size).toBe(0)
  })
})

describe('DELETE /api/me/face', () => {
  it('removes the object and clears faceKey', async () => {
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    await upload(cookie, PNG)
    const res = await call('DELETE', '/api/me/face', { cookie })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ user: { id: me.id, name: 'g-1', faceKey: null, onboarded: false, friendsCount: 0, requestCount: 0 } })
    expect(media.objects.size).toBe(0)
    expect((await row(me.id))!.faceKey).toBeNull()
  })

  it('answers 200 when there was no face', async () => {
    const me = await addUser('g-1')
    expect((await call('DELETE', '/api/me/face', { cookie: await cookieFor(me) })).status).toBe(200)
  })

  it('answers 401 when signed out', async () => {
    expect((await call('DELETE', '/api/me/face')).status).toBe(401)
  })
})

describe('GET /api/faces/:userId', () => {
  /** Maya with a PNG face, and the version her face URL carries. */
  async function mayaWithFace() {
    const maya = await addUser('g-maya', 'Maya')
    const res = await upload(await cookieFor(maya), PNG)
    const { user } = (await res.json()) as { user: { faceKey: string } }
    return { maya, version: user.faceKey }
  }

  const getFace = (userId: string, version: string, cookie?: string) => call('GET', `/api/faces/${userId}?v=${version}`, { cookie, origin: null })

  it('serves the owner their face with the stored type and locked-down headers', async () => {
    const { maya, version } = await mayaWithFace()
    const res = await call('GET', `/api/faces/${maya.id}?v=${version}`, { cookie: await cookieFor(maya) })
    expect(res.status).toBe(200)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(res.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox")
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable')
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true')
  })

  it('serves an accepted friend', async () => {
    const { maya, version } = await mayaWithFace()
    const leo = await addUser('g-leo')
    await befriend(leo, maya, 'accepted')
    const res = await getFace(maya.id, version, await cookieFor(leo))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/png')
  })

  it('answers 404 to a pending friend', async () => {
    const { maya, version } = await mayaWithFace()
    const leo = await addUser('g-leo')
    await befriend(leo, maya, 'pending')
    const res = await getFace(maya.id, version, await cookieFor(leo))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('answers 404 to a stranger', async () => {
    const { maya, version } = await mayaWithFace()
    const res = await getFace(maya.id, version, await cookieFor(await addUser('g-leo')))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('answers 404 when signed out', async () => {
    const { maya, version } = await mayaWithFace()
    for (const cookie of [undefined, `${SESSION_COOKIE}=stale`]) {
      const res = await getFace(maya.id, version, cookie)
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual({ error: 'not_found' })
    }
  })

  it('answers 404 to the owner when they have no face', async () => {
    const me = await addUser('g-1')
    const res = await getFace(me.id, 'x', await cookieFor(me))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('answers 404 for an unknown user', async () => {
    const me = await addUser('g-1')
    const res = await getFace(crypto.randomUUID(), 'x', await cookieFor(me))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('after a retake, the old version answers 404 and the new one 200', async () => {
    const { maya, version: old } = await mayaWithFace()
    const cookie = await cookieFor(maya)
    const res = await upload(cookie, WEBP, 'image/webp')
    const { user } = (await res.json()) as { user: { faceKey: string } }
    const stale = await getFace(maya.id, old, cookie)
    expect(stale.status).toBe(404)
    expect(await stale.json()).toEqual({ error: 'not_found' })
    const fresh = await getFace(maya.id, user.faceKey, cookie)
    expect(fresh.status).toBe(200)
    expect(fresh.headers.get('Content-Type')).toBe('image/webp')
  })

  it('a wrong or missing version answers 404, so an immutable URL always names one image', async () => {
    const { maya } = await mayaWithFace()
    const cookie = await cookieFor(maya)
    const wrong = await getFace(maya.id, crypto.randomUUID(), cookie)
    expect(wrong.status).toBe(404)
    expect(await wrong.json()).toEqual({ error: 'not_found' })
    const plain = await call('GET', `/api/faces/${maya.id}`, { cookie, origin: null })
    expect(plain.status).toBe(404)
    expect(await plain.json()).toEqual({ error: 'not_found' })
  })
})

const UNKNOWN_ID = '00000000-0000-0000-0000-000000000000'

/** `from` asks `to` to be friends, at NOW. */
const ask = (from: User, to: User) => requestFriendship(db, from.id, to.id, NOW)

type InviteBody = { code: string; name: string; createdAt: number; expiresAt: number }

async function makeInvite(cookie: string, name = 'Maya'): Promise<InviteBody> {
  const res = await call('POST', '/api/invites', { cookie, body: { name } })
  expect(res.status).toBe(201)
  return ((await res.json()) as { invite: InviteBody }).invite
}

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({ error: 'not_found' })
}

describe('signed out', () => {
  it.each([
    ['GET', '/api/friends'],
    ['POST', '/api/invites'],
    ['DELETE', `/api/invites/${'c'.repeat(22)}`],
    ['POST', `/api/friends/${UNKNOWN_ID}/accept`],
    ['DELETE', `/api/friends/${UNKNOWN_ID}`],
    ['POST', '/api/media'],
    ['DELETE', `/api/media/${UNKNOWN_ID}`],
    ['POST', '/api/recipes'],
  ])('answers 401 signed_out to %s %s', async (method, path) => {
    const res = await call(method, path, { body: method === 'POST' ? { name: 'Maya' } : undefined })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(await count('invites')).toBe(0)
  })
})

describe('GET /api/friends', () => {
  it('lists friends, incoming and sent requests and open invites, and nothing private about anyone', async () => {
    const me = await addUser('sub-me', 'Me')
    const friend = await addUser('sub-friend', 'Fay')
    const asker = await addUser('sub-asker', 'Ash')
    const asked = await addUser('sub-asked', 'Dee')
    const stranger = await addUser('sub-stranger', 'Sam')
    const faceKey = `faces/${friend.id}/11111111-1111-1111-1111-111111111111`
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(faceKey, friend.id).run()
    await ask(me, friend)
    await db.prepare("UPDATE friendships SET status = 'accepted'").run()
    await ask(asker, me)
    await ask(me, asked)
    await addInvite('mine', me.id)
    await addInvite('old', me.id, NOW - 14 * DAY)
    await addInvite('theirs', stranger.id)
    // Faces go only to accepted friends, so request heads are the blueberry even when they have one.
    for (const who of [asker, asked]) {
      await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(`faces/${who.id}/22222222-2222-2222-2222-222222222222`, who.id).run()
    }

    const res = await call('GET', '/api/friends', { cookie: await cookieFor(me) })
    expect(res.status).toBe(200)
    const body = await res.text()
    expect(JSON.parse(body)).toEqual({
      friends: [{ id: friend.id, name: 'Fay', faceKey: '11111111-1111-1111-1111-111111111111' }],
      requests: [{ id: asker.id, name: 'Ash', faceKey: null }],
      sent: [{ id: asked.id, name: 'Dee', faceKey: null }],
      invites: [{ code: 'mine', name: 'Friend', createdAt: NOW, expiresAt: NOW + 14 * DAY }],
    })
    expect(body).not.toMatch(/@|example\.com|sub-|faces\/|theirs/)
  })
})

describe('POST /api/invites', () => {
  it('answers 413 too_large to a body over 32 KB and makes nothing', async () => {
    const cookie = await cookieFor(await owner())
    const res = await call('POST', '/api/invites', { cookie, body: { name: 'Maya', pad: 'x'.repeat(32 * 1024) } })
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    expect(await count('invites')).toBe(0)
  })

  it('makes an invite with a trimmed name that the list then shows', async () => {
    const cookie = await cookieFor(await owner())
    const invite = await makeInvite(cookie, '  Maya  ')
    expect(invite).toEqual({ code: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/), name: 'Maya', createdAt: NOW, expiresAt: NOW + 14 * DAY })
    const list = await call('GET', '/api/friends', { cookie })
    expect(await list.json()).toMatchObject({ invites: [invite] })
  })

  it.each([
    ['blank', '  '],
    ['41 characters', 'M'.repeat(41)],
    ['only zero-width spaces', '\u200B\u200B'],
    ['with a right-to-left mark', 'Maya\u200F'],
    ['not a string', 7],
  ])('answers 400 bad_name for a name that is %s', async (_why, name) => {
    const res = await call('POST', '/api/invites', { cookie: await cookieFor(await owner()), body: { name } })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_name' })
    expect(await count('invites')).toBe(0)
  })

  it('answers 400 bad_request for a body that is not an object', async () => {
    const res = await call('POST', '/api/invites', { cookie: await cookieFor(await owner()), body: 'nope' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_request' })
  })

  const TOO_MANY = { error: 'too_many_invites', message: 'You have 20 open invites. Cancel one to make another.' }

  it('refuses the 21st open invite, counting neither expired ones nor anyone else\u2019s', async () => {
    const me = await owner()
    const other = await addUser('g-2')
    await addInvite('expired', me.id, NOW - 14 * DAY)
    await addInvite('theirs', other.id)
    const cookie = await cookieFor(me)
    for (let i = 0; i < 20; i++) await makeInvite(cookie)
    const res = await call('POST', '/api/invites', { cookie, body: { name: 'Maya' } })
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual(TOO_MANY)
    expect(await count('invites')).toBe(22)
  })

  it('holds the cap of 20 when many requests arrive at once', async () => {
    const cookie = await cookieFor(await owner())
    const all = await Promise.all(Array.from({ length: 25 }, () => call('POST', '/api/invites', { cookie, body: { name: 'Maya' } })))
    expect(all.filter((res) => res.status === 201)).toHaveLength(20)
    expect(all.filter((res) => res.status === 429)).toHaveLength(5)
    expect(await count('invites')).toBe(20)
  })
})

describe('DELETE /api/invites/:code', () => {
  it("cancels the caller's open invite once", async () => {
    const cookie = await cookieFor(await owner())
    const { code } = await makeInvite(cookie)
    const res = await call('DELETE', `/api/invites/${code}`, { cookie })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(await count('invites')).toBe(0)
    await expectNotFound(await call('DELETE', `/api/invites/${code}`, { cookie }))
  })

  it("answers 404 for another person's code and keeps it", async () => {
    const { code } = await makeInvite(await cookieFor(await owner()))
    const other = await cookieFor(await addUser('g-2'))
    await expectNotFound(await call('DELETE', `/api/invites/${code}`, { cookie: other }))
    expect(await count('invites')).toBe(1)
  })

  it.each([
    ['used', NOW, NOW],
    ['expired', NOW - 14 * DAY, null],
  ])("answers 404 for the caller's %s invite and keeps it", async (_why, createdAt, usedAt) => {
    const me = await owner()
    const code = 'c'.repeat(22)
    await addInvite(code, me.id, createdAt)
    await db.prepare('UPDATE invites SET used_at = ?').bind(usedAt).run()
    await expectNotFound(await call('DELETE', `/api/invites/${code}`, { cookie: await cookieFor(me) }))
    expect(await count('invites')).toBe(1)
  })

  it.each(['c'.repeat(21), 'c'.repeat(23), `${'c'.repeat(21)}!`])('answers 404 for the malformed code %s', async (code) => {
    await expectNotFound(await call('DELETE', `/api/invites/${code}`, { cookie: await cookieFor(await owner()) }))
  })

  it('never writes a code to the log, whatever the answer', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const cookie = await cookieFor(await owner())
    const { code } = await makeInvite(cookie)
    log.mockClear()
    await call('DELETE', `/api/invites/${code}`, { cookie })
    await call('DELETE', `/api/invites/${code}`, { cookie })
    await call('DELETE', `/api/invites/${code}`)
    await call('DELETE', `/api/invites/${code}`, { cookie, origin: 'https://evil.example' })
    await call('GET', `/api/invites/${code}`, { cookie })
    await call('DELETE', `/api/invites/${code}/`, { cookie })
    const lines = log.mock.calls.map(([line]) => line as string)
    expect(lines).toHaveLength(6)
    for (const line of lines) {
      expect(line).not.toContain(code)
      expect(JSON.parse(line)).toMatchObject({ path: '/api/invites/<redacted>' })
    }
  })
})

describe('POST /api/friends/:id/accept', () => {
  it('lets the person asked accept, and returns the new friend', async () => {
    const me = await addUser('g-1', 'Me')
    const asker = await addUser('g-2', 'Ash')
    await ask(asker, me)
    const res = await call('POST', `/api/friends/${asker.id}/accept`, { cookie: await cookieFor(me) })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ friend: { id: asker.id, name: 'Ash', faceKey: null } })
    expect(await db.prepare('SELECT status, accepted_at AS acceptedAt FROM friendships').first()).toEqual({ status: 'accepted', acceptedAt: NOW })
  })

  it('answers 404 to the requester and to a stranger, and stays pending', async () => {
    const me = await addUser('g-1')
    const asker = await addUser('g-2')
    const stranger = await addUser('g-3')
    await ask(asker, me)
    await expectNotFound(await call('POST', `/api/friends/${me.id}/accept`, { cookie: await cookieFor(asker) }))
    const cookie = await cookieFor(stranger)
    for (const id of [me.id, asker.id, stranger.id, UNKNOWN_ID]) await expectNotFound(await call('POST', `/api/friends/${id}/accept`, { cookie }))
    expect(await db.prepare('SELECT status FROM friendships').first()).toEqual({ status: 'pending' })
  })

  it('answers 404 for an id that is not a lowercase UUID', async () => {
    const cookie = await cookieFor(await owner())
    for (const id of ['nope', 'ABCDEF00-0000-0000-0000-000000000000', '-'.repeat(36)]) {
      await expectNotFound(await call('POST', `/api/friends/${id}/accept`, { cookie }))
      await expectNotFound(await call('DELETE', `/api/friends/${id}`, { cookie }))
    }
  })
})

describe('POST /api/session with an invite, for an existing account', () => {
  const MAYA = { sub: 'g-2', email: 'maya@example.com', name: 'Maya' }
  const maya = () => createUser(db, { googleSub: MAYA.sub, email: MAYA.email, name: 'Maya' }, NOW)
  const openCount = async () => (await db.prepare('SELECT COUNT(*) AS n FROM invites WHERE used_at IS NULL').first<{ n: number }>())!.n
  const friendships = () =>
    db.prepare('SELECT user_a, user_b, status, requested_by FROM friendships').all().then((r) => r.results)

  it('re-friends after a removal: the new link is spent and the inviter sees a request from the invitee', async () => {
    const inviter = await owner()
    const inviterCookie = await cookieFor(inviter)
    const first = await makeInvite(inviterCookie)
    const joined = await signIn(MAYA, first.code)
    const { user } = (await joined.json()) as { user: { id: string } }
    expect((await call('DELETE', `/api/friends/${user.id}`, { cookie: inviterCookie })).status).toBe(204)
    expect(await count('friendships')).toBe(0)

    const again = await makeInvite(inviterCookie)
    const res = await signIn(MAYA, again.code)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: { id: user.id, requestCount: 0 } })
    const [a, b] = [inviter.id, user.id].sort()
    expect(await friendships()).toEqual([{ user_a: a, user_b: b, status: 'pending', requested_by: user.id }])
    expect(await db.prepare('SELECT used_by, used_at FROM invites WHERE code = ?').bind(again.code).first()).toEqual({ used_by: user.id, used_at: NOW })
    const list = await call('GET', '/api/friends', { cookie: inviterCookie })
    expect(await list.json()).toMatchObject({ friends: [], requests: [{ id: user.id, name: 'Maya' }], invites: [] })
  })

  it.each([
    ['an accepted friend', 'accepted'],
    ['a pair with a pending request', 'pending'],
  ] as const)('just signs in %s and leaves the link open', async (_who, status) => {
    const inviter = await owner()
    const me = await maya()
    await befriend(me, inviter, status)
    await addInvite('code-1', inviter.id)
    const res = await signIn(MAYA, 'code-1')
    expect(res.status).toBe(200)
    expect(await friendships()).toEqual([expect.objectContaining({ status, requested_by: me.id })])
    expect(await openCount()).toBe(1)
  })

  it('just signs in someone who opens their own link and leaves it open', async () => {
    const me = await maya()
    await addInvite('own-code', me.id)
    const res = await signIn(MAYA, 'own-code')
    expect(res.status).toBe(200)
    expect(await count('friendships')).toBe(0)
    expect(await openCount()).toBe(1)
  })

  it('signs in with an expired link and changes nothing', async () => {
    const inviter = await owner()
    await maya()
    await addInvite('code-1', inviter.id, NOW - 14 * DAY)
    const res = await signIn(MAYA, 'code-1')
    expect(res.status).toBe(200)
    expect(await count('friendships')).toBe(0)
    expect(await db.prepare('SELECT used_by, used_at FROM invites').first()).toEqual({ used_by: null, used_at: null })
  })

  it('does not re-friend through the old link it already spent', async () => {
    const inviter = await owner()
    const me = await maya()
    await addInvite('old', inviter.id, NOW - DAY)
    await db.prepare('UPDATE invites SET used_by = ?, used_at = ?').bind(me.id, NOW - DAY).run()
    expect((await signIn(MAYA, 'old')).status).toBe(200)
    expect(await count('friendships')).toBe(0)
  })

  it('makes one request when the same account signs in twice at once with one link', async () => {
    const inviter = await owner()
    const me = await maya()
    await addInvite('code-1', inviter.id)
    const both = await Promise.all([signIn(MAYA, 'code-1'), signIn(MAYA, 'code-1')])
    expect(both.map((res) => res.status)).toEqual([200, 200])
    expect(await friendships()).toEqual([expect.objectContaining({ status: 'pending', requested_by: me.id })])
    expect(await openCount()).toBe(0)
  })

  it('leaves the second link open when one account opens two links from one inviter at once', async () => {
    const inviter = await owner()
    await maya()
    await addInvite('code-1', inviter.id)
    await addInvite('code-2', inviter.id)
    const both = await Promise.all([signIn(MAYA, 'code-1'), signIn(MAYA, 'code-2')])
    expect(both.map((res) => res.status)).toEqual([200, 200])
    expect(await count('friendships')).toBe(1)
    expect(await openCount()).toBe(1)
  })
})

describe('POST /api/invites/:code/use', () => {
  const CODE = 'k'.repeat(22)
  const use = (cookie: string | undefined, code = CODE, origin: string | null = PAGES) =>
    call('POST', `/api/invites/${code}/use`, { cookie, origin })
  const friendships = () =>
    db.prepare('SELECT user_a, user_b, status, requested_by FROM friendships').all().then((r) => r.results)
  const invite = () => db.prepare('SELECT used_by, used_at FROM invites WHERE code = ?').bind(CODE).first()

  it('spends an open link from someone with no friendship row and sends them a request', async () => {
    const inviter = await addUser('g-1', 'Ava')
    const me = await addUser('g-2', 'Bo')
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(`faces/${inviter.id}/11111111-1111-1111-1111-111111111111`, inviter.id).run()
    await addInvite(CODE, inviter.id)
    const res = await use(await cookieFor(me))
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(await res.json()).toEqual({ result: 'requested', to: { id: inviter.id, name: 'Ava', faceKey: null } })
    const [a, b] = [inviter.id, me.id].sort()
    expect(await friendships()).toEqual([{ user_a: a, user_b: b, status: 'pending', requested_by: me.id }])
    expect(await invite()).toEqual({ used_by: me.id, used_at: NOW })
  })

  it.each([
    ['an accepted friend', 'accepted'],
    ['a pair with a pending request', 'pending'],
  ] as const)('answers already for %s and leaves the link open', async (_who, status) => {
    const inviter = await addUser('g-1', 'Ava')
    const me = await addUser('g-2', 'Bo')
    await befriend(inviter, me, status)
    await addInvite(CODE, inviter.id)
    const res = await use(await cookieFor(me))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result: 'already', status, to: { id: inviter.id, name: 'Ava', faceKey: null } })
    expect(await friendships()).toEqual([expect.objectContaining({ status, requested_by: inviter.id })])
    expect(await invite()).toEqual({ used_by: null, used_at: null })
  })

  it('answers own for your own link and leaves it open', async () => {
    const me = await addUser('g-1')
    await addInvite(CODE, me.id)
    const res = await use(await cookieFor(me))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result: 'own' })
    expect(await count('friendships')).toBe(0)
    expect(await invite()).toEqual({ used_by: null, used_at: null })
  })

  it.each(['pending', 'accepted'] as const)('answers already (%s) when the person who spent the link opens it again, even once it has expired', async (status) => {
    const inviter = await addUser('g-1', 'Ava')
    const me = await addUser('g-2', 'Bo')
    await addInvite(CODE, inviter.id, NOW - 15 * DAY)
    await db.prepare('UPDATE invites SET used_by = ?, used_at = ?').bind(me.id, NOW - 15 * DAY).run()
    await befriend(me, inviter, status)
    const res = await use(await cookieFor(me))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result: 'already', status, to: { id: inviter.id, name: 'Ava', faceKey: null } })
    expect(await friendships()).toEqual([expect.objectContaining({ status, requested_by: me.id })])
    expect(await invite()).toEqual({ used_by: me.id, used_at: NOW - 15 * DAY })
  })

  it('answers invite_needed to the person who spent the link once the pair is gone', async () => {
    const inviter = await addUser('g-1')
    const me = await addUser('g-2')
    await addInvite(CODE, inviter.id)
    await db.prepare('UPDATE invites SET used_by = ?, used_at = ?').bind(me.id, NOW - DAY).run()
    const res = await use(await cookieFor(me))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
    expect(await count('friendships')).toBe(0)
  })

  it('answers invite_needed to someone else opening a spent link, even with a friendship of their own', async () => {
    const inviter = await addUser('g-1')
    const spender = await addUser('g-2')
    const me = await addUser('g-3')
    await befriend(inviter, me, 'accepted')
    await addInvite(CODE, inviter.id)
    await db.prepare('UPDATE invites SET used_by = ?, used_at = ?').bind(spender.id, NOW - DAY).run()
    const res = await use(await cookieFor(me))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
  })

  it('answers 403 invite_expired for an expired unused link and changes nothing', async () => {
    const inviter = await addUser('g-1')
    await addInvite(CODE, inviter.id, NOW - 14 * DAY)
    const res = await use(await cookieFor(await addUser('g-2')))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'invite_expired', message: 'This invite has expired. Ask your friend for a new link.' })
    expect(await count('friendships')).toBe(0)
    expect(await invite()).toEqual({ used_by: null, used_at: null })
  })

  it.each([
    ['unknown', async () => {}],
    ['used', async (inviterId: string, otherId: string) => {
      await addInvite(CODE, inviterId)
      await db.prepare('UPDATE invites SET used_by = ?, used_at = ?').bind(otherId, NOW - DAY).run()
    }],
    ['cancelled', async (inviterId: string) => {
      await addInvite(CODE, inviterId)
      await db.prepare('DELETE FROM invites').run()
    }],
  ])('answers 403 invite_needed for an %s link and writes nothing', async (_why, setUp) => {
    const inviter = await addUser('g-1')
    const other = await addUser('g-3')
    await setUp(inviter.id, other.id)
    const res = await use(await cookieFor(await addUser('g-2')))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
    expect(await count('friendships')).toBe(0)
  })

  it.each(['c'.repeat(21), 'c'.repeat(23), `${'c'.repeat(21)}!`])('answers 403 invite_needed for the malformed code %s', async (code) => {
    const res = await use(await cookieFor(await addUser('g-2')), encodeURIComponent(code))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
  })

  it('answers 403 to a foreign Origin before any database work', async () => {
    const res = await use(undefined, CODE, 'https://evil.example')
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: 'forbidden' })
    const noOrigin = await use(undefined, CODE, null)
    expect(noOrigin.status).toBe(403)
  })

  it('answers 401 signed_out without a session and leaves the link open', async () => {
    await addInvite(CODE, (await addUser('g-1')).id)
    const res = await use(undefined)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(await invite()).toEqual({ used_by: null, used_at: null })
  })

  it('never writes the code to the log', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const inviter = await addUser('g-1')
    const cookie = await cookieFor(await addUser('g-2'))
    await addInvite(CODE, inviter.id)
    log.mockClear()
    await use(cookie)
    await use(cookie)
    await use(undefined)
    await use(cookie, CODE, 'https://evil.example')
    const lines = log.mock.calls.map(([line]) => line as string)
    expect(lines).toHaveLength(4)
    for (const line of lines) {
      expect(line).not.toContain(CODE)
      expect(JSON.parse(line)).toMatchObject({ path: '/api/invites/<redacted>' })
    }
  })
})

describe('DELETE /api/friends/:id', () => {
  it.each([
    ['the person asked declines', 'pending', 'b'],
    ['the requester withdraws', 'pending', 'a'],
    ['one friend removes', 'accepted', 'a'],
    ['the other friend removes', 'accepted', 'b'],
  ] as const)('answers 204 when %s', async (_why, status, who) => {
    const a = await addUser('g-1')
    const b = await addUser('g-2')
    await befriend(a, b, status)
    const [me, other] = who === 'a' ? [a, b] : [b, a]
    const res = await call('DELETE', `/api/friends/${other.id}`, { cookie: await cookieFor(me) })
    expect(res.status).toBe(204)
    expect(await count('friendships')).toBe(0)
  })

  it('answers 404 to a stranger and keeps the friendship', async () => {
    const a = await addUser('g-1')
    const b = await addUser('g-2')
    await befriend(a, b, 'accepted')
    const cookie = await cookieFor(await addUser('g-3'))
    for (const id of [a.id, b.id, UNKNOWN_ID]) await expectNotFound(await call('DELETE', `/api/friends/${id}`, { cookie }))
    expect(await count('friendships')).toBe(1)
  })
})

describe('requestCount', () => {
  it('counts only the requests waiting for the signed-in person', async () => {
    const me = await addUser('g-1')
    await ask(await addUser('g-2'), me)
    await ask(await addUser('g-3'), me)
    await ask(me, await addUser('g-4'))
    const res = await call('GET', '/api/me', { cookie: await cookieFor(me) })
    expect(await res.json()).toMatchObject({ user: { requestCount: 2 } })
  })
})

type FeedBody = { items: { id: string; sender: { id: string; name: string; faceKey: string | null }; title: string; recipientCount: number; createdAt: number }[]; next: string | null }

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const addItem = (n: number, senderId: string, createdAt: number) =>
  db
    .prepare('INSERT INTO feed_items (id, sender_id, title, recipient_count, created_at) VALUES (?, ?, ?, 2, ?)')
    .bind(uuid(n), senderId, `Dish ${n}`, createdAt)
    .run()

async function feed(cookie: string, query = ''): Promise<FeedBody> {
  const res = await call('GET', `/api/feed${query}`, { cookie })
  expect(res.status).toBe(200)
  return (await res.json()) as FeedBody
}

describe('GET /api/feed', () => {
  it('answers 401 signed_out without a session', async () => {
    const res = await call('GET', '/api/feed')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
  })

  it('returns items with only the public fields of the sender', async () => {
    const me = await addUser('sub-me', 'Me')
    const friend = await addUser('sub-friend', 'Fay')
    const faceKey = `faces/${friend.id}/11111111-1111-1111-1111-111111111111`
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(faceKey, friend.id).run()
    await ask(me, friend)
    await acceptRequest(db, friend.id, me.id, NOW)
    await addItem(1, friend.id, NOW)

    const res = await call('GET', '/api/feed', { cookie: await cookieFor(me) })
    expect(res.status).toBe(200)
    const body = await res.text()
    expect(JSON.parse(body)).toEqual({
      items: [
        {
          id: uuid(1),
          sender: { id: friend.id, name: 'Fay', faceKey: '11111111-1111-1111-1111-111111111111' },
          title: 'Dish 1',
          recipientCount: 2,
          createdAt: NOW,
        },
      ],
      next: null,
    })
    expect(body).not.toMatch(/@|example\.com|sub-|faces\//)
  })

  it('pages 65 items as 30, 30 and 5, unmoved by items that arrive in between', async () => {
    const me = await addUser('sub-me')
    const cookie = await cookieFor(me)
    // Three items share each timestamp, so both page breaks fall inside or next to a tie.
    for (let n = 1; n <= 65; n++) await addItem(n, me.id, NOW - 1000 + Math.floor(n / 3))
    const first = await feed(cookie)
    expect(first.next).toBe(`${first.items[29]!.createdAt}.${first.items[29]!.id}`)
    for (let n = 66; n <= 68; n++) await addItem(n, me.id, NOW)
    const second = await feed(cookie, `?before=${first.next}`)
    const third = await feed(cookie, `?before=${second.next}`)
    expect([first, second, third].map((page) => page.items.length)).toEqual([30, 30, 5])
    expect(third.next).toBeNull()
    const seen = [first, second, third].flatMap((page) => page.items.map((item) => item.id))
    expect(seen).toEqual(Array.from({ length: 65 }, (_, i) => uuid(65 - i)))
  })

  it('has no next when the last page is exactly full', async () => {
    const me = await addUser('sub-me')
    for (let n = 1; n <= 2; n++) await addItem(n, me.id, NOW)
    expect((await feed(await cookieFor(me), '?limit=2')).next).toBeNull()
  })

  it.each([
    ['', 30],
    ['?limit=', 30],
    ['?limit=abc', 30],
    ['?limit=0', 1],
    ['?limit=-4', 1],
    ['?limit=7', 7],
    ['?limit=500', 50],
  ])('takes "%s" as a limit of %i', async (query, length) => {
    const me = await addUser('sub-me')
    for (let n = 1; n <= 51; n++) await addItem(n, me.id, NOW)
    expect((await feed(await cookieFor(me), query)).items).toHaveLength(length)
  })

  it.each([
    '',
    'abc',
    String(NOW),
    `${NOW}.`,
    `.${uuid(1)}`,
    `${NOW}.not-a-uuid`,
    `1.5.${uuid(1)}`,
    `-1.${uuid(1)}`,
    `${'9'.repeat(20)}.${uuid(1)}`,
    `${NOW}.${uuid(1)}x`,
  ])('answers 400 bad_request to before=%s', async (before) => {
    const me = await addUser('sub-me')
    const res = await call('GET', `/api/feed?before=${before}`, { cookie: await cookieFor(me) })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_request', message: 'The before cursor is not valid.' })
  })
})

describe('POST /api/dev-feed-item', () => {
  const dev = () => testEnv({ DB: db, DEV_AUTH: 'on' })
  const share = (cookie: string | undefined, body: unknown, e: Env = dev(), base = LOCAL) =>
    call('POST', '/api/dev-feed-item', { base, origin: VITE, cookie, body }, e)

  it('is not found without DEV_AUTH or off localhost, and adds nothing', async () => {
    const cookie = await cookieFor(await addUser('sub-me'))
    const body = { title: 'Soup', recipientCount: 2 }
    await expectNotFound(await share(cookie, body, testEnv({ DB: db, DEV_AUTH: undefined, APP_ORIGIN: VITE })))
    await expectNotFound(await share(cookie, body, testEnv({ DB: db, DEV_AUTH: 'on', APP_ORIGIN: VITE }), WORKER))
    expect(await count('feed_items')).toBe(0)
  })

  it('answers 401 signed_out without a session', async () => {
    const res = await share(undefined, { title: 'Soup', recipientCount: 2 })
    expect(res.status).toBe(401)
    expect(await count('feed_items')).toBe(0)
  })

  it("adds a trimmed item for the signed-in user, which shows in their feed", async () => {
    const me = await addUser('sub-me', 'Me')
    const cookie = await cookieFor(me)
    expect((await share(cookie, { title: `  ${'a'.repeat(100)}  `, recipientCount: 50 })).status).toBe(201)
    expect((await feed(cookie)).items).toEqual([
      { id: expect.stringMatching(UUID), sender: { id: me.id, name: 'Me', faceKey: null }, title: 'a'.repeat(100), recipientCount: 50, createdAt: NOW },
    ])
  })

  it.each([
    [{}],
    [{ title: '   ', recipientCount: 1 }],
    [{ title: 'a'.repeat(101), recipientCount: 1 }],
    [{ title: 7, recipientCount: 1 }],
    [{ title: 'Soup' }],
    [{ title: 'Soup', recipientCount: 0 }],
    [{ title: 'Soup', recipientCount: 51 }],
    [{ title: 'Soup', recipientCount: 1.5 }],
    [{ title: 'Soup', recipientCount: '2' }],
    ['not json'],
  ])('answers 400 for %j', async (body) => {
    const res = await share(await cookieFor(await addUser('sub-me')), body)
    expect(res.status).toBe(400)
    expect(await count('feed_items')).toBe(0)
  })
})

const MB = 1024 * 1024
const MAX_IMAGE = 5 * MB
const MAX_VIDEO = 25 * MB

type MediaBody = { media: { key: string; type: 'image' | 'video' } }

/** A raw step upload, as the app sends it. `length` is the Content-Length header a browser sends with a file. */
function postMedia(cookie: string | undefined, data: BodyInit, type: string, length?: number, e: Env = env) {
  const headers: Record<string, string> = { Origin: PAGES, 'Content-Type': type, ...(cookie ? { Cookie: cookie } : {}) }
  if (length !== undefined) headers['Content-Length'] = String(length)
  const init: RequestInit & { duplex?: 'half' } = { method: 'POST', headers, body: data, duplex: 'half' }
  return handleApi(new Request(`${WORKER}/api/media`, init), e, NOW)
}

/** `head` padded with zeros to `size` bytes. */
function fileOf(head: Uint8Array, size: number): Uint8Array {
  const data = new Uint8Array(size)
  data.set(head)
  return data
}

/** Uploads `data` as `type`, with its length, and returns the key the app gets back. */
async function uploaded(cookie: string, data: Uint8Array = JPEG, type = 'image/jpeg'): Promise<string> {
  const res = await postMedia(cookie, data, type, data.byteLength)
  expect(res.status).toBe(201)
  return ((await res.json()) as MediaBody).media.key
}

const mediaRows = async () =>
  (await db.prepare('SELECT key, owner_id AS ownerId, kind, content_type AS contentType, bytes, created_at AS createdAt FROM media').all()).results

const dropMedia = (cookie: string | undefined, key: string, origin: string | null = PAGES) => call('DELETE', `/api/media/${key}`, { cookie, origin })

/** Makes each of `others` an accepted friend of `me`. */
async function befriendAll(me: User, ...others: User[]) {
  for (const other of others) {
    await ask(me, other)
    await acceptRequest(db, other.id, me.id, NOW)
  }
}

const send = (cookie: string | undefined, body: unknown) => call('POST', '/api/recipes', { cookie, body })

/** A valid send to `recipientIds`, with `over` replacing top-level fields. */
const recipe = (recipientIds: string[], over: Record<string, unknown> = {}) => ({
  title: 'Avocado toast',
  ingredients: [{ name: 'ripe avocado', qty: '1', unit: 'whole' }],
  steps: [
    { text: 'Mash the avocado.', action: 'mash' },
    { text: 'Spread it on the toast.', action: 'spread' },
  ],
  recipientIds,
  ...over,
})

const stirSteps = (n: number, text = 'Stir it.') => Array.from({ length: n }, () => ({ text, action: 'stir' }))

/** Nothing a refused send could have written. */
async function expectNothingSent() {
  expect(await count('recipes')).toBe(0)
  expect(await count('feed_items')).toBe(0)
  expect(await count('recipe_media')).toBe(0)
}

describe('POST /api/media', () => {
  it.each([
    ['a JPEG', JPEG, 'image/jpeg', 'image'],
    ['a PNG', PNG, 'image/png', 'image'],
    ['a WebP', WEBP, 'image/webp', 'image'],
    ['an MP4', MP4, 'video/mp4', 'video'],
    ['a QuickTime movie', MOV, 'video/quicktime', 'video'],
    ['a WebM', WEBM, 'video/webm', 'video'],
  ])('stores %s under media/<id>/<uuid> with its row, and answers with the uuid and kind', async (_name, head, type, kind) => {
    const me = await addUser('g-1')
    const data = fileOf(head, 1000)
    const res = await postMedia(await cookieFor(me), data, type, data.byteLength)
    expect(res.status).toBe(201)
    const body = (await res.json()) as MediaBody
    expect(body).toEqual({ media: { key: expect.stringMatching(UUID), type: kind } })
    const key = `media/${me.id}/${body.media.key}`
    expect([...media.objects.keys()]).toEqual([key])
    expect(media.objects.get(key)).toEqual({ data, contentType: type })
    expect(await mediaRows()).toEqual([{ key, ownerId: me.id, kind, contentType: type, bytes: 1000, createdAt: NOW }])
  })

  it.each([
    ['a photo', JPEG, 'image/jpeg'],
    ['a video', WEBM, 'video/webm'],
  ])('stores %s sent without a Content-Length', async (_name, head, type) => {
    const me = await addUser('g-1')
    const data = fileOf(head, 70_000)
    const res = await postMedia(await cookieFor(me), data, type)
    expect(res.status).toBe(201)
    expect([...media.objects.values()]).toEqual([{ data, contentType: type }])
    expect(await mediaRows()).toMatchObject([{ bytes: 70_000 }])
  })

  it.each([
    ['a 5 MB photo with a Content-Length', JPEG, 'image/jpeg', MAX_IMAGE, true],
    ['a 5 MB photo without one', JPEG, 'image/jpeg', MAX_IMAGE, false],
    ['a 25 MB video with a Content-Length', MP4, 'video/mp4', MAX_VIDEO, true],
    ['a 25 MB video without one', MP4, 'video/mp4', MAX_VIDEO, false],
  ])('accepts %s, the cap for its kind', async (_name, head, type, size, withLength) => {
    const me = await addUser('g-1')
    const res = await postMedia(await cookieFor(me), fileOf(head, size), type, withLength ? size : undefined)
    expect(res.status).toBe(201)
    expect(await mediaRows()).toMatchObject([{ bytes: size }])
    expect([...media.objects.values()][0]!.data.byteLength).toBe(size)
  })

  it.each([
    ['a photo of 5 MB + 1', JPEG, 'image/jpeg', MAX_IMAGE + 1],
    ['a video of 25 MB + 1', MP4, 'video/mp4', MAX_VIDEO + 1],
  ])('answers 413 too_large to %s sent without a Content-Length, and writes nothing', async (_name, head, type, size) => {
    const me = await addUser('g-1')
    const res = await postMedia(await cookieFor(me), fileOf(head, size), type)
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it.each([
    ['a photo', 'image/jpeg', MAX_IMAGE + 1],
    ['a video', 'video/mp4', MAX_VIDEO + 1],
  ])('answers 413 to %s whose Content-Length is over its cap, without reading the body', async (_name, type, size) => {
    const me = await addUser('g-1')
    let pulled = false
    // highWaterMark 0: the stream pulls only when someone reads it.
    const body = new ReadableStream(
      {
        pull() {
          pulled = true
          throw new Error('body read')
        },
      },
      { highWaterMark: 0 },
    )
    const res = await postMedia(await cookieFor(me), body, type, size)
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    expect(pulled).toBe(false)
    expect(media.objects.size).toBe(0)
  })

  it.each([
    ['in later chunks', 50],
    ['in its first chunk', 150],
  ])('answers 413 when the body holds more than its Content-Length %s, and writes nothing', async (_where, chunk) => {
    const me = await addUser('g-1')
    const file = fileOf(JPEG, 150)
    const body = new ReadableStream({
      start(controller) {
        for (let at = 0; at < file.byteLength; at += chunk) controller.enqueue(file.slice(at, at + chunk))
        controller.close()
      },
    })
    const res = await postMedia(await cookieFor(me), body, 'image/jpeg', 100)
    expect(res.status).toBe(413)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it.each([
    ['HTML sent as video/mp4', bytes('<!DOCTYPE html><script>alert(1)</script>'), 'video/mp4'],
    ['an SVG sent as image/png', bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png'],
    ['a PDF sent as image/jpeg', bytes('%PDF-1.7\n%'), 'image/jpeg'],
    ['a JPEG sent as video/mp4', JPEG, 'video/mp4'],
    ['a PNG sent as image/jpeg', PNG, 'image/jpeg'],
    ['a QuickTime movie sent as video/mp4', MOV, 'video/mp4'],
    ['a WebM sent as video/quicktime', WEBM, 'video/quicktime'],
    ['a PNG sent as image/svg+xml', PNG, 'image/svg+xml'],
    ['an MP4 sent as application/octet-stream', MP4, 'application/octet-stream'],
    ['an MP4 sent with no type', MP4, ''],
    ['an empty body', new Uint8Array(), 'image/jpeg'],
  ])('answers 415 bad_media for %s and writes nothing', async (_name, head, type) => {
    const me = await addUser('g-1')
    const data = head.byteLength ? fileOf(head, 200) : head
    const res = await postMedia(await cookieFor(me), data, type, data.byteLength)
    expect(res.status).toBe(415)
    expect(await res.json()).toMatchObject({ error: 'bad_media' })
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it('answers 500 and removes the object when the D1 write fails', async () => {
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    const failing = new Proxy(db, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop)
        return (sql: string) =>
          sql.startsWith('INSERT INTO media') ? { bind: () => ({ run: async () => Promise.reject(new Error('D1 insert failed')) }) } : target.prepare(sql)
      },
    })
    const res = await postMedia(cookie, fileOf(MP4, 1000), 'video/mp4', 1000, testEnv({ DB: failing, MEDIA: media as unknown as Env['MEDIA'] }))
    expect(res.status).toBe(500)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
  })

  it('answers 500 and keeps no row when R2 put throws', async () => {
    const me = await addUser('g-1')
    media.failPut = true
    const res = await postMedia(await cookieFor(me), fileOf(MP4, 1000), 'video/mp4', 1000)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'server' })
    expect(await count('media')).toBe(0)
  })

  it('answers 401 when signed out and writes nothing', async () => {
    const res = await postMedia(undefined, JPEG, 'image/jpeg', JPEG.byteLength)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(media.objects.size).toBe(0)
  })
})

describe('DELETE /api/media/:key', () => {
  it('lets the owner remove an upload that no recipe uses', async () => {
    const cookie = await cookieFor(await addUser('g-1'))
    const key = await uploaded(cookie)
    const res = await dropMedia(cookie, key)
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(media.objects.size).toBe(0)
    expect(await count('media')).toBe(0)
    await expectNotFound(await dropMedia(cookie, key))
  })

  it('answers 404 to anyone but the owner, even a friend, and keeps the upload', async () => {
    const me = await addUser('g-1')
    const friend = await addUser('g-2')
    await befriendAll(me, friend)
    const key = await uploaded(await cookieFor(me))
    await expectNotFound(await dropMedia(await cookieFor(friend), key))
    expect(media.objects.size).toBe(1)
    expect(await count('media')).toBe(1)
  })

  it('answers 404 once the upload is in a sent recipe, and keeps it', async () => {
    const me = await addUser('g-1')
    const friend = await addUser('g-2')
    await befriendAll(me, friend)
    const cookie = await cookieFor(me)
    const key = await uploaded(cookie)
    const sent = await send(cookie, recipe([friend.id], { steps: [{ text: 'Toast the bread.', action: 'toast', media: { key, type: 'image' } }] }))
    expect(sent.status).toBe(201)
    await expectNotFound(await dropMedia(cookie, key))
    expect(media.objects.size).toBe(1)
    expect(await count('media')).toBe(1)
  })

  it.each([UNKNOWN_ID, 'ABCDEF00-0000-4000-8000-000000000000', 'not-a-key'])('answers 404 for the unknown or malformed key %s', async (key) => {
    await expectNotFound(await dropMedia(await cookieFor(await addUser('g-1')), key))
  })

  it('still answers 204 when the object cannot be deleted, and logs only the key prefix', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const me = await addUser('g-1')
    const cookie = await cookieFor(me)
    const key = await uploaded(cookie)
    media.failDelete = true
    const res = await dropMedia(cookie, key)
    expect(res.status).toBe(204)
    expect(await count('media')).toBe(0)
    expect(error).toHaveBeenCalledOnce()
    const logged = error.mock.calls[0]!.map(String).join(' ')
    expect(logged).toContain(`media/${me.id}`)
    expect(logged).not.toContain(key)
  })
})

describe('POST /api/recipes', () => {
  it('sends to two friends: a recipe row each, one feed item and the media links, keeping only the checked fields', async () => {
    const me = await addUser('g-me', 'Me')
    const fay = await addUser('g-fay', 'Fay')
    const gus = await addUser('g-gus', 'Gus')
    await db.prepare('UPDATE users SET face_key = ? WHERE id = ?').bind(`faces/${fay.id}/11111111-1111-1111-1111-111111111111`, fay.id).run()
    await befriendAll(me, fay, gus)
    const cookie = await cookieFor(me)
    const photo = await uploaded(cookie)
    const clip = await uploaded(cookie, MP4, 'video/mp4')

    const res = await send(cookie, {
      title: '  Avocado toast  ',
      ingredients: [
        { name: ' ripe avocado ', qty: ' 1 ', unit: 'whole', id: 7 },
        { name: 'salt', qty: '', unit: '' },
      ],
      steps: [
        { text: ' Mash the avocado. ', action: 'mash', media: { key: photo, type: 'image', url: 'https://evil.example' } },
        { text: 'Spread it on the toast.', action: 'spread', media: { key: clip, type: 'video' }, note: 'extra' },
        { text: 'Serve.', action: 'serve', media: null },
      ],
      servings: 2,
      recipientIds: [gus.id, fay.id],
      nutrition: { kcal: 320 },
    })

    expect(res.status).toBe(201)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({
      sentTo: [
        { id: fay.id, name: 'Fay', faceKey: '11111111-1111-1111-1111-111111111111' },
        { id: gus.id, name: 'Gus', faceKey: null },
      ],
    })
    expect(text).not.toMatch(/faces\/|@|example\.com/)

    const payload = {
      title: 'Avocado toast',
      steps: [
        { text: 'Mash the avocado.', action: 'mash', media: { key: photo, type: 'image' } },
        { text: 'Spread it on the toast.', action: 'spread', media: { key: clip, type: 'video' } },
        { text: 'Serve.', action: 'serve' },
      ],
      ingredients: [
        { name: 'ripe avocado', qty: '1', unit: 'whole' },
        { name: 'salt', qty: '', unit: '' },
      ],
      servings: 2,
    }
    const { results: rows } = await db
      .prepare('SELECT sender_id AS senderId, recipient_id AS recipientId, title, payload, created_at AS createdAt FROM recipes ORDER BY recipient_id')
      .all<{ senderId: string; recipientId: string; title: string; payload: string; createdAt: number }>()
    const byId = [fay, gus].sort((a, b) => (a.id < b.id ? -1 : 1))
    expect(rows.map((row) => ({ ...row, payload: JSON.parse(row.payload) }))).toEqual(
      byId.map((to) => ({ senderId: me.id, recipientId: to.id, title: 'Avocado toast', payload, createdAt: NOW })),
    )
    const { results: ids } = await db.prepare('SELECT id FROM recipes').all<{ id: string }>()
    expect(ids.map(({ id }) => id)).toEqual([expect.stringMatching(UUID), expect.stringMatching(UUID)])
    expect(ids[0]!.id).not.toBe(ids[1]!.id)

    expect((await db.prepare('SELECT id, sender_id AS senderId, title, recipient_count AS recipientCount, created_at AS createdAt FROM feed_items').all()).results).toEqual([
      { id: expect.stringMatching(UUID), senderId: me.id, title: 'Avocado toast', recipientCount: 2, createdAt: NOW },
    ])

    const { results: links } = await db.prepare('SELECT recipe_id AS recipeId, media_key AS mediaKey FROM recipe_media').all()
    expect(links).toHaveLength(4)
    expect(links).toEqual(expect.arrayContaining(ids.flatMap(({ id }) => [photo, clip].map((key) => ({ recipeId: id, mediaKey: `media/${me.id}/${key}` })))))
  })

  it.each([
    ['not given', {}],
    ['null', { servings: null }],
  ])('leaves servings out of the payload when it is %s', async (_why, over) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    expect((await send(await cookieFor(me), recipe([fay.id], over))).status).toBe(201)
    const row = await db.prepare('SELECT payload FROM recipes').first<{ payload: string }>()
    expect(JSON.parse(row!.payload)).not.toHaveProperty('servings')
  })

  it('accepts every limit at its edge', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const res = await send(await cookieFor(me), {
      title: `  ${'T'.repeat(80)}  `,
      ingredients: Array.from({ length: 40 }, () => ({ name: 'n'.repeat(80), qty: 'q'.repeat(20), unit: 'u'.repeat(20) })),
      steps: stirSteps(8, 's'.repeat(200)),
      servings: 50,
      recipientIds: [fay.id],
    })
    expect(res.status).toBe(201)
    expect(await count('recipes')).toBe(1)
  })

  it.each([
    ['a pending friend', 'pending'],
    ['a stranger', 'stranger'],
    ['the sender', 'self'],
    ['an unknown id', 'unknown'],
  ] as const)('refuses a send that includes %s with 400 bad_recipients, and writes nothing', async (_why, who) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    const other = await addUser('g-other')
    await befriendAll(me, fay)
    if (who === 'pending') await ask(me, other)
    const cookie = await cookieFor(me)
    const photo = await uploaded(cookie)
    const id = { pending: other.id, stranger: other.id, self: me.id, unknown: UNKNOWN_ID }[who]
    const res = await send(cookie, recipe([fay.id, id], { steps: [{ text: 'Toast the bread.', action: 'toast', media: { key: photo, type: 'image' } }] }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_recipients' })
    await expectNothingSent()
  })

  it.each([
    ["someone else's upload", 'theirs'],
    ['a key nobody uploaded', 'unknown'],
    ['a photo sent as a video', 'kind'],
  ] as const)('refuses a step with %s with 400 bad_media, and writes nothing', async (_why, which) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const cookie = await cookieFor(me)
    const mine = await uploaded(cookie)
    const theirs = await uploaded(await cookieFor(fay))
    const attached = { theirs: { key: theirs, type: 'image' }, unknown: { key: UNKNOWN_ID, type: 'image' }, kind: { key: mine, type: 'video' } }[which]
    const steps = [
      { text: 'Mash the avocado.', action: 'mash', media: { key: mine, type: 'image' } },
      { text: 'Toast the bread.', action: 'toast', media: attached },
    ]
    const res = await send(cookie, recipe([fay.id], { steps }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_media' })
    await expectNothingSent()
  })

  const step = { text: 'Stir it.', action: 'stir' }
  const row = { name: 'oats', qty: '1', unit: 'cup' }

  it.each([
    ['a title of 81 characters', { title: 'T'.repeat(81) }, /title/],
    ['a blank title', { title: '   ' }, /title/],
    ['no title', { title: undefined }, /title/],
    ['a title that is not text', { title: 7 }, /title/],
    ['no steps', { steps: [] }, /steps/],
    ['9 steps', { steps: stirSteps(9) }, /steps/],
    ['steps that are not a list', { steps: 'Stir it.' }, /steps/],
    ['a step of 201 characters', { steps: [{ ...step, text: 's'.repeat(201) }] }, /step/],
    ['a blank step', { steps: [{ ...step, text: '  ' }] }, /step/],
    ['a step that is not an object', { steps: ['Stir it.'] }, /step/],
    ['the wave action', { steps: [{ ...step, action: 'wave' }] }, /action/],
    ['an action not in the list', { steps: [{ ...step, action: 'dance' }] }, /action/],
    ['media of another type', { steps: [{ ...step, media: { key: UNKNOWN_ID, type: 'audio' } }] }, /media/],
    ['media without a key', { steps: [{ ...step, media: { type: 'image' } }] }, /media/],
    ['41 ingredient rows', { ingredients: Array.from({ length: 41 }, () => row) }, /ingredient/i],
    ['ingredients that are not a list', { ingredients: 'oats' }, /ingredient/i],
    ['no ingredients', { ingredients: undefined }, /ingredient/i],
    ['an ingredient name of 81 characters', { ingredients: [{ ...row, name: 'n'.repeat(81) }] }, /ingredient/i],
    ['a blank ingredient name', { ingredients: [{ ...row, name: ' ' }] }, /ingredient/i],
    ['a quantity of 21 characters', { ingredients: [{ ...row, qty: 'q'.repeat(21) }] }, /ingredient/i],
    ['a unit of 21 characters', { ingredients: [{ ...row, unit: 'u'.repeat(21) }] }, /ingredient/i],
    ['a quantity that is not text', { ingredients: [{ ...row, qty: 1 }] }, /ingredient/i],
    ['a row that is not an object', { ingredients: ['oats'] }, /ingredient/i],
    ['0 servings', { servings: 0 }, /servings/i],
    ['51 servings', { servings: 51 }, /servings/i],
    ['1.5 servings', { servings: 1.5 }, /servings/i],
    ['servings as text', { servings: '2' }, /servings/i],
    ['no recipients', { recipientIds: [] }, /friends/],
    ['51 recipients', { recipientIds: Array.from({ length: 51 }, (_, i) => uuid(i)) }, /friends/],
    ['a repeated recipient', { recipientIds: [uuid(1), uuid(1)] }, /friends/],
    ['recipients that are not a list', { recipientIds: 'everyone' }, /friends/],
    ['a recipient id that is not text', { recipientIds: [7] }, /friends/],
  ])('answers 400 bad_recipe for %s, and writes nothing', async (_why, over, message) => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const res = await send(await cookieFor(me), recipe([fay.id], over))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_recipe', message: expect.stringMatching(message) })
    await expectNothingSent()
  })

  // A control character takes 6 bytes in JSON (\u0001): the only way fields within their limits reach 32 KB.
  const C = '\u0001'
  const heavyRows = Array.from({ length: 40 }, () => ({ name: C.repeat(80), qty: C.repeat(20), unit: C.repeat(20) }))

  it('refuses a payload over 32 KB with 400 bad_recipe, though each field is within its limit', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const body = recipe([fay.id], { title: C.repeat(80), ingredients: heavyRows, steps: stirSteps(8, C.repeat(200)) })
    expect(JSON.stringify(body).length).toBeLessThan(64 * 1024)
    const res = await send(await cookieFor(me), body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_recipe', message: expect.stringMatching(/32 KB/) })
    await expectNothingSent()
  })

  it('sends a payload just under 32 KB to 50 friends, though the body is over the usual 32 KB cap', async () => {
    const me = await addUser('g-me')
    const friends: User[] = []
    for (let i = 0; i < 50; i++) friends.push(await addUser(`g-${i}`))
    await befriendAll(me, ...friends)
    const body = recipe(
      friends.map((friend) => friend.id),
      { title: 'Near the limit', ingredients: heavyRows, steps: stirSteps(2, C.repeat(200)) },
    )
    expect(JSON.stringify(body).length).toBeGreaterThan(32 * 1024)
    const res = await send(await cookieFor(me), body)
    expect(res.status).toBe(201)
    expect(((await res.json()) as { sentTo: unknown[] }).sentTo).toHaveLength(50)
    expect(await count('recipes')).toBe(50)
    expect(await db.prepare('SELECT recipient_count AS n FROM feed_items').first()).toEqual({ n: 50 })
    const { payload } = (await db.prepare('SELECT payload FROM recipes LIMIT 1').first<{ payload: string }>())!
    const size = new TextEncoder().encode(payload).byteLength
    expect(size).toBeGreaterThan(31 * 1024)
    expect(size).toBeLessThanOrEqual(32 * 1024)
  })

  it('answers 413 too_large to a body over 64 KB, and writes nothing', async () => {
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    await befriendAll(me, fay)
    const res = await send(await cookieFor(me), recipe([fay.id], { pad: 'x'.repeat(64 * 1024) }))
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    await expectNothingSent()
  })
})

describe('media and send logs', () => {
  it('never writes a title, step text, ingredient name or media key', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const me = await addUser('g-me')
    const fay = await addUser('g-fay')
    const pending = await addUser('g-pending')
    await befriendAll(me, fay)
    await ask(me, pending)
    const cookie = await cookieFor(me)
    const key = await uploaded(cookie)
    const spare = await uploaded(cookie, MP4, 'video/mp4')
    const body = recipe([fay.id], {
      title: 'Secret family porridge',
      ingredients: [{ name: 'grandma oats', qty: '1', unit: 'cup' }],
      steps: [{ text: 'Whisper to the oats.', action: 'stir', media: { key, type: 'image' } }],
    })
    expect((await send(cookie, { ...body, recipientIds: [fay.id, pending.id] })).status).toBe(400)
    expect((await send(cookie, body)).status).toBe(201)
    expect((await dropMedia(cookie, spare)).status).toBe(204)
    expect((await dropMedia(cookie, key)).status).toBe(404)
    const lines = [...log.mock.calls, ...error.mock.calls].map((args) => args.map(String).join(' '))
    for (const line of lines) {
      for (const secret of ['Secret family porridge', 'grandma oats', 'Whisper to the oats.', key, spare]) expect(line).not.toContain(secret)
    }
    expect(log.mock.calls.map(([line]) => (JSON.parse(line as string) as { path: string }).path)).toEqual([
      '/api/media',
      '/api/media',
      '/api/recipes',
      '/api/recipes',
      '/api/media/<redacted>',
      '/api/media/<redacted>',
    ])
  })

  it('writes /api/media/<redacted> for any path that holds a key, whatever the answer', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const cookie = await cookieFor(await addUser('g-me'))
    const key = await uploaded(cookie)
    log.mockClear()
    await dropMedia(cookie, key)
    await dropMedia(cookie, key)
    await dropMedia(undefined, key)
    await dropMedia(cookie, key, 'https://evil.example')
    await call('GET', `/api/media/${key}`, { cookie })
    await call('DELETE', `/api/media/${key}/`, { cookie })
    const lines = log.mock.calls.map(([line]) => line as string)
    expect(lines.map((line) => (JSON.parse(line) as { status: number }).status)).toEqual([204, 404, 401, 403, 404, 404])
    for (const line of lines) {
      expect(line).not.toContain(key)
      expect(JSON.parse(line)).toMatchObject({ path: '/api/media/<redacted>' })
    }
  })
})
