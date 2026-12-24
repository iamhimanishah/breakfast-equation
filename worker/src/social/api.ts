/** The social app's /api routes: Google sign-in, invite-only sign-up, sessions, the local dev sign-in, names, onboarding and faces. */

import type { Env } from '../env.ts'
import { json } from '../http.ts'
// useInvite is renamed here because the linter reads any use...() call as a React hook.
import {
  areFriends,
  countFriends,
  createUser,
  deleteUser,
  findOpenInvite,
  findUserByGoogleSub,
  findUserById,
  finishOnboarding,
  requestFriendship,
  setFaceKey,
  setName,
  useInvite as claimInvite,
  type User,
} from './db.ts'
import { faceObjectKey, faceVersion, imageType } from './faces.ts'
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
/** A name the user chooses: trimmed, 1 to 40 characters. Sign-in still accepts up to MAX_NAME from Google. */
const MAX_CHOSEN_NAME = 40
const MAX_FACE = 262_144
const FACE_PATH = /^\/api\/faces\/([0-9a-f-]{36})$/

const INVITE_NEEDED = { error: 'invite_needed', message: 'You need an invite from a friend to join.' }
const UNAVAILABLE = { error: 'unavailable', message: 'Sign-in is unavailable right now. Try again in a minute.' }
const NOT_FOUND = { error: 'not_found' }
const SIGNED_OUT = { error: 'signed_out' }
const BAD_NAME = { error: 'bad_name', message: 'A name is 1 to 40 characters.' }
const BAD_IMAGE = { error: 'bad_image', message: 'Send a PNG or WebP image.' }
const TOO_LARGE = { error: 'too_large', message: 'The image is over 256 KB.' }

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
  if (route === 'POST /api/me/name') return changeName(req, env, now, cors, false)
  if (route === 'POST /api/me/onboarded') return changeName(req, env, now, cors, true)
  if (route === 'POST /api/me/face') return uploadFace(req, env, now, cors)
  if (route === 'DELETE /api/me/face') return removeFace(req, env, now, cors)
  const face = req.method === 'GET' ? FACE_PATH.exec(url.pathname) : null
  if (face) return serveFace(req, env, now, face[1]!, cors)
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
  return json(200, { user: await ownUser(env.DB, user) }, { ...cors, 'Set-Cookie': sessionCookie(token, secure) })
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
    return json(401, SIGNED_OUT, token ? { ...cors, 'Set-Cookie': clearCookie(secure) } : cors)
  }
  // Send the cookie again so the browser's copy slides along with the database row.
  return json(200, { user: await ownUser(env.DB, user) }, { ...cors, 'Set-Cookie': sessionCookie(token, secure) })
}

/** POST /api/me/name, or with `onboard` POST /api/me/onboarded: both take `{name}`. */
async function changeName(req: Request, env: Env, now: number, cors: Cors, onboard: boolean): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const body = await readBody(req)
  if (!body) return badRequest(cors)
  const name = chosenName(body.name)
  if (!name) return json(400, BAD_NAME, cors)
  if (onboard) {
    await finishOnboarding(env.DB, user.id, name, now)
    return json(200, { user: await ownUser(env.DB, { ...user, name, onboardedAt: now }) }, cors)
  }
  await setName(env.DB, user.id, name)
  return json(200, { user: await ownUser(env.DB, { ...user, name }) }, cors)
}

/**
 * POST /api/me/face with the raw image as the body. Nothing reaches R2 until the size, type and magic
 * bytes pass. The new object is written before the key is saved, so a failure leaves the old face in place.
 */
async function uploadFace(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_FACE) return json(413, TOO_LARGE, cors)
  const declared = req.headers.get('Content-Type')?.split(';')[0]!.trim().toLowerCase()
  if (declared !== 'image/webp' && declared !== 'image/png') return json(415, BAD_IMAGE, cors)
  const bytes = await readCapped(req, MAX_FACE)
  if (!bytes) return json(413, TOO_LARGE, cors)
  if (imageType(bytes) !== declared) return json(415, BAD_IMAGE, cors)

  const key = faceObjectKey(user.id, crypto.randomUUID())
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: declared } })
  let old: string | null
  try {
    old = await setFaceKey(env.DB, user.id, key)
  } catch (e) {
    await deleteFaceObject(env, key, user.id)
    throw e
  }
  if (old) await deleteFaceObject(env, old, user.id)
  return json(200, { user: await ownUser(env.DB, { ...user, faceKey: key }) }, cors)
}

async function removeFace(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const old = await setFaceKey(env.DB, user.id, null)
  if (old) await deleteFaceObject(env, old, user.id)
  return json(200, { user: await ownUser(env.DB, { ...user, faceKey: null }) }, cors)
}

/**
 * GET /api/faces/:userId?v=<faceKey>. Only the owner and accepted friends get the image; everyone else
 * gets the same 404 as for a user who does not exist, so the answer never confirms that someone is there.
 * `v` is required and must be the current version, so each immutable URL names exactly one image.
 * The app and the API are same-site (localhost in dev, the custom domain from S7), so a plain
 * <img src> sends the SameSite=Lax session cookie and needs no CORS preflight.
 */
async function serveFace(req: Request, env: Env, now: number, userId: string, cors: Cors): Promise<Response> {
  const viewer = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!viewer) return json(404, NOT_FOUND, cors)
  if (viewer.id !== userId && !(await areFriends(env.DB, viewer.id, userId))) return json(404, NOT_FOUND, cors)
  const owner = viewer.id === userId ? viewer : await findUserById(env.DB, userId)
  // The URL carries the version: an old one must not keep serving the current face.
  const v = new URL(req.url).searchParams.get('v')
  if (!owner?.faceKey || v !== faceVersion(owner.faceKey)) return json(404, NOT_FOUND, cors)
  const object = await env.MEDIA.get(owner.faceKey)
  if (!object) return json(404, NOT_FOUND, cors)
  return new Response(object.body, {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  })
}

/** Best effort: a leftover object costs storage, not privacy. Logs only `faces/<userId>`, never the key or bytes. */
async function deleteFaceObject(env: Env, key: string, userId: string): Promise<void> {
  try {
    await env.MEDIA.delete(key)
  } catch (e) {
    console.error(JSON.stringify({ why: 'face delete failed', prefix: `faces/${userId}`, error: e instanceof Error ? e.name : 'unknown' }))
  }
}

/**
 * The body, or null once it passes `max` bytes. Counts bytes as they stream in and stops reading there,
 * so a missing or wrong Content-Length cannot make the Worker hold more than `max` plus one chunk.
 */
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array()
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

/** All any response says about another user: never their email, Google id or R2 key. */
function publicUser(user: User): { id: string; name: string; faceKey: string | null } {
  return { id: user.id, name: user.name, faceKey: faceVersion(user.faceKey) }
}

/** The signed-in user's view of themselves: the public fields plus what the app needs to route them. */
async function ownUser(db: D1Database, user: User): Promise<ReturnType<typeof publicUser> & { onboarded: boolean; friendsCount: number }> {
  return { ...publicUser(user), onboarded: user.onboardedAt !== null, friendsCount: await countFriends(db, user.id) }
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

/** Control characters break one-line layouts; bidi overrides and isolates can make a name display as other text. */
const HIDDEN_CHARS = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u

/** A name the user typed: trimmed, 1 to MAX_CHOSEN_NAME characters, no hidden characters, or null. */
function chosenName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return name !== '' && name.length <= MAX_CHOSEN_NAME && !HIDDEN_CHARS.test(name) ? name : null
}

/** undefined when absent, false when present but not acceptable. */
function optionalText(value: unknown, max: number): string | undefined | false {
  if (value === undefined || value === null || value === '') return undefined
  return text(value, max) ?? false
}

function badRequest(cors: Cors): Response {
  return json(400, { error: 'bad_request', message: 'Send the fields this route needs as a JSON object.' }, cors)
}
