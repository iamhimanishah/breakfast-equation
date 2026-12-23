import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index.ts'
import type { Env } from '../src/env.ts'
import { handleApi } from '../src/social/api.ts'
import { createUser, type User } from '../src/social/db.ts'
import { SESSION_COOKIE, SESSION_DAYS, startSession } from '../src/social/session.ts'
import { testD1 } from './d1.ts'
import { googleSigner } from './google-token.ts'
import { PAGES, post, testEnv } from './helpers.ts'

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
let env: Env

beforeEach(() => {
  db = testD1()
  env = testEnv({ DB: db })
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

async function addInvite(code: string, ownerId: string) {
  await db
    .prepare('INSERT INTO invites (code, owner_id, invitee_name, invitee_contact, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(code, ownerId, 'Friend', 'friend@example.com', NOW)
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

  it('creates the owner on first sign-in, whatever the email case, and returns only id, name and faceKey', async () => {
    const res = await signIn({ sub: 'g-1', email: 'Owner@Example.COM', name: 'Himani' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { user: Record<string, unknown> }
    expect(Object.keys(body)).toEqual(['user'])
    expect(Object.keys(body.user).sort()).toEqual(['faceKey', 'id', 'name'])
    expect(body.user).toMatchObject({ name: 'Himani', faceKey: null })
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

  it('removes the new account when another sign-in spends the invite first', async () => {
    const inviter = await owner()
    await addInvite('code-1', inviter.id)
    // The invite looks open, then the claim finds it already spent, as when two people use it at once.
    const racing = new Proxy(db, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop)
        return (sql: string) => (sql.startsWith('UPDATE invites') ? target.prepare(`${sql} AND 0`) : target.prepare(sql))
      },
    })
    const res = await signIn({ sub: 'g-2', email: 'maya@example.com' }, 'code-1', testEnv({ DB: racing }))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual(INVITE_NEEDED)
    expect(await count('users')).toBe(1)
    expect(await count('friendships')).toBe(0)
  })

  it('signs a returning user in to the same account', async () => {
    const first = (await (await signIn({ sub: 'g-1', email: 'owner@example.com' })).json()) as { user: { id: string } }
    const res = await signIn({ sub: 'g-1', email: 'owner@example.com' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(first)
    expect(await count('users')).toBe(1)
  })

  it('just signs in an existing user who opens an invite, leaving it open and asking nobody', async () => {
    const inviter = await owner()
    const maya = await createUser(db, { googleSub: 'g-2', email: 'maya@example.com', name: 'Maya' }, NOW)
    await addInvite('code-1', inviter.id)
    await addInvite('own-code', maya.id)
    for (const code of ['code-1', 'own-code']) {
      const res = await signIn({ sub: 'g-2', email: 'maya@example.com' }, code)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ user: { id: maya.id, name: 'Maya', faceKey: null } })
    }
    expect(await count('friendships')).toBe(0)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM invites WHERE used_at IS NULL').first()).toEqual({ n: 2 })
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
    expect(await res.json()).toEqual({ user: { id: user.id, name: 'Himani', faceKey: null } })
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
  ])('refuses %s %s from origin %s before touching the database', async (method, path, origin) => {
    // testEnv's default DB throws if used.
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
