/** Sign-in sessions: the browser holds a random token, D1 holds only its SHA-256. */

import { findUserById, type User } from './db.ts'

export const SESSION_COOKIE = 'be_session'
export const SESSION_DAYS = 30

const DAY = 86_400_000
const LIFETIME = SESSION_DAYS * DAY

export async function startSession(db: D1Database, userId: string, now: number): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  await db
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, now + LIFETIME)
    .run()
  return token
}

/** The signed-in user, or null. A session used more than a day after its last renewal is renewed. */
export async function readSession(db: D1Database, cookieHeader: string | null, now: number): Promise<User | null> {
  const token = readSessionToken(cookieHeader)
  if (!token) return null
  const hash = await sha256(token)
  const session = await db
    .prepare('SELECT user_id AS userId, expires_at AS expiresAt FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(hash, now)
    .first<{ userId: string; expiresAt: number }>()
  if (!session) return null
  if (session.expiresAt - now < LIFETIME - DAY) {
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + LIFETIME, hash).run()
  }
  return findUserById(db, session.userId)
}

/** Deletes that user's expired sessions, so the table does not keep growing. */
export async function pruneExpiredSessions(db: D1Database, userId: string, now: number): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(userId, now).run()
}

export async function endSession(db: D1Database, cookieHeader: string | null): Promise<void> {
  const token = readSessionToken(cookieHeader)
  if (!token) return
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run()
}

export function sessionCookie(token: string, secure: boolean): string {
  return cookie(token, LIFETIME / 1000, secure)
}

export function clearCookie(secure: boolean): string {
  return cookie('', 0, secure)
}

function cookie(value: string, maxAge: number, secure: boolean): string {
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

/** The session token from a Cookie header, or null. */
export function readSessionToken(cookieHeader: string | null): string | null {
  const prefix = `${SESSION_COOKIE}=`
  const pair = cookieHeader?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))
  return pair?.slice(prefix.length) || null
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
