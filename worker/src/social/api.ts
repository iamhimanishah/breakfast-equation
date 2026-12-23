/** The social app's /api routes: Google sign-in, invite-only sign-up, sessions and the local dev sign-in. */

import type { Env } from '../env.ts'
import { json } from '../http.ts'
// useInvite is renamed here because the linter reads any use...() call as a React hook.
import { createUser, deleteUser, findOpenInvite, findUserByGoogleSub, requestFriendship, useInvite as claimInvite, type User } from './db.ts'
import { googleKeys, verifyGoogleIdToken } from './google.ts'
import { clearCookie, endSession, pruneExpiredSessions, readSession, readSessionToken, sessionCookie, startSession } from './session.ts'

type GetKeys = () => Promise<JsonWebKey[]>
type Cors = Record<string, string>

const LOCAL_HOSTS = ['localhost', '127.0.0.1']
const VITE_ORIGIN = 'http://localhost:5173'
const MAX_CREDENTIAL = 8192
const MAX_INVITE = 100
const MAX_EMAIL = 254
const MAX_NAME = 100

const INVITE_NEEDED = { error: 'invite_needed', message: 'You need an invite from a friend to join.' }
const UNAVAILABLE = { error: 'unavailable', message: 'Sign-in is unavailable right now. Try again in a minute.' }
const NOT_FOUND = { error: 'not_found' }

export async function handleApi(req: Request, env: Env, now = Date.now(), getKeys: GetKeys = googleKeys): Promise<Response> {
  const started = Date.now()
  const url = new URL(req.url)
  const local = LOCAL_HOSTS.includes(url.hostname)
  const devAuth = env.DEV_AUTH === 'on'
  const secure = !local
  const origin = req.headers.get('Origin')
  const allowed = origin !== null && [env.APP_ORIGIN, ...(devAuth ? [VITE_ORIGIN] : [])].includes(origin)
  const cors: Cors = allowed ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' } : { Vary: 'Origin' }

  let res: Response
  let why: string | undefined
  try {
    res = await dispatch(req, url, env, now, getKeys, { local, devAuth, secure, allowed, cors })
  } catch (e) {
    // With the CORS headers, so the app can read the failure instead of seeing a network error.
    res = json(500, { error: 'server' }, cors)
    // Only D1 or logic errors get here: body and token parse errors are caught where they happen
    // and answered as 4xx, so no request data reaches the log.
    why = e instanceof Error ? `${e.name}: ${e.message}` : 'unknown error'
  }
  // Method, path, status, timing and why it failed: never an email, name, token or cookie.
  console.log(JSON.stringify({ method: req.method, path: url.pathname, status: res.status, ms: Date.now() - started, ...(why ? { why } : {}) }))
  return res
}

async function dispatch(
  req: Request,
  url: URL,
  env: Env,
  now: number,
  getKeys: GetKeys,
  { local, devAuth, secure, allowed, cors }: { local: boolean; devAuth: boolean; secure: boolean; allowed: boolean; cors: Cors },
): Promise<Response> {
  // Anything that can change state must come from the app: refuse before any database work.
  if (req.method !== 'GET' && !allowed) return json(403, { error: 'forbidden', message: 'This origin may not call the API.' }, cors)
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
    })
  }

  const route = `${req.method} ${url.pathname}`
  if (route === 'POST /api/session') return googleSignIn(req, env, now, getKeys, secure, cors)
  if (route === 'GET /api/me') return me(req, env, now, secure, cors)
  if (route === 'DELETE /api/session') {
    await endSession(env.DB, req.headers.get('Cookie'))
    return new Response(null, { status: 204, headers: { ...cors, 'Set-Cookie': clearCookie(secure) } })
  }
  if (route === 'POST /api/dev-session' && devAuth && local) return devSignIn(req, env, now, secure, cors)
  return json(404, NOT_FOUND, cors)
}

async function googleSignIn(req: Request, env: Env, now: number, getKeys: GetKeys, secure: boolean, cors: Cors): Promise<Response> {
  const body = await readBody(req)
  if (!body) return badRequest(cors)
  const credential = text(body.credential, MAX_CREDENTIAL)
  const invite = optionalText(body.invite, MAX_INVITE)
  if (!credential || invite === false) return badRequest(cors)
  let claims: Awaited<ReturnType<typeof verifyGoogleIdToken>>
  try {
    claims = await verifyGoogleIdToken(credential, env.GOOGLE_CLIENT_ID, now, getKeys)
  } catch (e) {
    // Google's keys could not be fetched: not the token's fault.
    console.error('Google key fetch failed:', e instanceof Error ? e.message : 'unknown error')
    return json(503, UNAVAILABLE, cors)
  }
  if (!claims) return json(401, { error: 'bad_token' }, cors)
  return signIn(env, { googleSub: claims.sub, email: claims.email, name: claims.name }, invite, now, secure, cors)
}

/** Local testing only: the caller says who they are. handleApi checks DEV_AUTH and the host first. */
async function devSignIn(req: Request, env: Env, now: number, secure: boolean, cors: Cors): Promise<Response> {
  const body = await readBody(req)
  if (!body) return badRequest(cors)
  const email = text(body.email, MAX_EMAIL)
  const name = text(body.name, MAX_NAME)
  const invite = optionalText(body.invite, MAX_INVITE)
  if (!email || !email.includes('@') || !name || invite === false) return badRequest(cors)
  return signIn(env, { googleSub: `dev:${email.toLowerCase()}`, email, name }, invite, now, secure, cors)
}

async function signIn(
  env: Env,
  who: { googleSub: string; email: string; name: string },
  invite: string | undefined,
  now: number,
  secure: boolean,
  cors: Cors,
): Promise<Response> {
  const user = await admit(env, who, invite, now)
  if (!user) return json(403, INVITE_NEEDED, cors)
  await pruneExpiredSessions(env.DB, user.id, now)
  const token = await startSession(env.DB, user.id, now)
  return json(200, { user: publicUser(user) }, { ...cors, 'Set-Cookie': sessionCookie(token, secure) })
}

/**
 * An existing user is signed in as they are, even from an invite link (the invite stays open).
 * A new user needs to be the owner or hold an open invite, which they spend and which asks its owner to be friends.
 */
async function admit(env: Env, who: { googleSub: string; email: string; name: string }, invite: string | undefined, now: number): Promise<User | null> {
  const existing = await findUserByGoogleSub(env.DB, who.googleSub)
  if (existing) return existing
  const owner = env.OWNER_EMAIL?.trim().toLowerCase()
  if (owner && who.email.toLowerCase() === owner) return (await createOrFindUser(env.DB, who, now)).user
  if (!invite) return null
  const open = await findOpenInvite(env.DB, invite)
  // Another sign-in of this account may have spent the invite since the lookup above.
  if (!open) return findUserByGoogleSub(env.DB, who.googleSub)
  const { user, created } = await createOrFindUser(env.DB, who, now)
  if (!created) return user
  if (!(await claimInvite(env.DB, invite, user.id, now))) {
    // Someone else spent it between the two reads.
    await deleteUser(env.DB, user.id)
    return null
  }
  await requestFriendship(env.DB, user.id, open.ownerId, now)
  return user
}

/** Two first sign-ins of one account can both get here: the one that loses signs in to the account the other made. */
async function createOrFindUser(
  db: D1Database,
  who: { googleSub: string; email: string; name: string },
  now: number,
): Promise<{ user: User; created: boolean }> {
  try {
    return { user: await createUser(db, who, now), created: true }
  } catch (e) {
    if (!(e instanceof Error && e.message.includes('UNIQUE constraint failed: users.google_sub'))) throw e
    const user = await findUserByGoogleSub(db, who.googleSub)
    if (!user) throw e
    return { user, created: false }
  }
}

async function me(req: Request, env: Env, now: number, secure: boolean, cors: Cors): Promise<Response> {
  const cookieHeader = req.headers.get('Cookie')
  const token = readSessionToken(cookieHeader)
  const user = token ? await readSession(env.DB, cookieHeader, now) : null
  if (!token || !user) {
    // A cookie that no longer maps to a session is cleared, so the browser stops sending it.
    return json(401, { error: 'signed_out' }, token ? { ...cors, 'Set-Cookie': clearCookie(secure) } : cors)
  }
  // Send the cookie again so the browser's copy slides along with the database row.
  return json(200, { user: publicUser(user) }, { ...cors, 'Set-Cookie': sessionCookie(token, secure) })
}

/** All any response says about a user: never their email or Google id. */
function publicUser(user: User): { id: string; name: string; faceKey: string | null } {
  return { id: user.id, name: user.name, faceKey: user.faceKey }
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await req.json()
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** A non-blank string up to `max` characters, or null. */
function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() !== '' && value.length <= max ? value.trim() : null
}

/** undefined when absent, false when present but not acceptable. */
function optionalText(value: unknown, max: number): string | undefined | false {
  if (value === undefined || value === null || value === '') return undefined
  return text(value, max) ?? false
}

function badRequest(cors: Cors): Response {
  return json(400, { error: 'bad_request', message: 'Send the fields this route needs as a JSON object.' }, cors)
}
