import { beforeEach, describe, expect, it } from 'vitest'
import { createUser, type User } from '../src/social/db.ts'
import {
  SESSION_COOKIE,
  SESSION_DAYS,
  clearCookie,
  endSession,
  readSession,
  readSessionToken,
  sessionCookie,
  startSession,
} from '../src/social/session.ts'
import { testD1 } from './d1.ts'

const DAY = 86_400_000
const NOW = 1_800_000_000_000

let db: D1Database
let user: User

beforeEach(async () => {
  db = testD1()
  user = await createUser(db, { googleSub: 'g-1', email: 'a@example.com', name: 'A' }, NOW)
})

const header = (token: string) => `${SESSION_COOKIE}=${token}`
const rows = async () =>
  (await db.prepare('SELECT * FROM sessions ORDER BY expires_at').all<Record<string, unknown>>()).results

describe('startSession', () => {
  it('returns a 32 byte base64url token and stores only its SHA-256', async () => {
    const token = await startSession(db, user.id, NOW)
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const [row] = await rows()
    expect(Object.values(row!)).not.toContain(token)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
    expect(row).toEqual({ token_hash: hex, user_id: user.id, expires_at: NOW + SESSION_DAYS * DAY })
  })

  it('gives a different token each time', async () => {
    expect(await startSession(db, user.id, NOW)).not.toBe(await startSession(db, user.id, NOW))
  })
})

describe('readSession', () => {
  it('returns the user, among other cookies and spaces', async () => {
    const token = await startSession(db, user.id, NOW)
    expect(await readSession(db, header(token), NOW)).toEqual(user)
    expect(await readSession(db, `theme=dark;  ${header(token)} ; x=a=b`, NOW)).toEqual(user)
  })

  it('returns null without a matching be_session cookie', async () => {
    const token = await startSession(db, user.id, NOW)
    for (const cookie of [null, '', 'theme=dark', `x${header(token)}`, header('nope'), header('')]) {
      expect(await readSession(db, cookie, NOW)).toBeNull()
    }
  })

  it('reads an expired session as null and leaves its expiry alone', async () => {
    const token = await startSession(db, user.id, NOW)
    expect(await readSession(db, header(token), NOW + SESSION_DAYS * DAY)).toBeNull()
    expect((await rows())[0]!.expires_at).toBe(NOW + SESSION_DAYS * DAY)
  })

  it('slides expiry only when less than 29 days remain', async () => {
    const token = await startSession(db, user.id, NOW)
    await readSession(db, header(token), NOW + DAY)
    expect((await rows())[0]!.expires_at).toBe(NOW + 30 * DAY)
    await readSession(db, header(token), NOW + DAY + 1)
    expect((await rows())[0]!.expires_at).toBe(NOW + DAY + 1 + 30 * DAY)
  })
})

describe('endSession', () => {
  it('removes only the row for this cookie', async () => {
    const token = await startSession(db, user.id, NOW)
    const other = await startSession(db, user.id, NOW)
    await endSession(db, header(token))
    expect(await rows()).toHaveLength(1)
    expect(await readSession(db, header(other), NOW)).toEqual(user)
  })

  it('does nothing without a session cookie', async () => {
    await startSession(db, user.id, NOW)
    await endSession(db, null)
    await endSession(db, 'theme=dark')
    expect(await rows()).toHaveLength(1)
  })
})

describe('cookies', () => {
  it('builds the session cookie', () => {
    expect(sessionCookie('tok', true)).toBe('be_session=tok; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000; Secure')
    expect(sessionCookie('tok', false)).toBe('be_session=tok; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000')
  })

  it('clears the session cookie', () => {
    expect(clearCookie(true)).toBe('be_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure')
    expect(clearCookie(false)).toBe('be_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0')
  })

  it('reads the token from a Cookie header', () => {
    expect(readSessionToken('a=1; be_session=tok; b=2')).toBe('tok')
    expect(readSessionToken('be_session=')).toBeNull()
    expect(readSessionToken('other=1')).toBeNull()
    expect(readSessionToken(null)).toBeNull()
  })
})
