/** The social app's /api routes: Google sign-in, invite-only sign-up, sessions, the local dev sign-in, names, onboarding, faces, invites, friends, the feed, the AI breakdown, step media and sending recipes. */

import type { Env } from '../env.ts'
import { siteCap, visitorLimit } from '../caps.ts'
import { UnreadableError, UpstreamError } from '../errors.ts'
import { json } from '../http.ts'
import { callOpenAI } from '../openai.ts'
import { BREAKDOWN_SCHEMA, breakdownPrompt, checkBreakdown, STEP_ACTIONS } from './breakdown.ts'
import {
  acceptRequest,
  addFeedItem,
  addMedia,
  areFriends,
  befriendWithInvite,
  cancelInvite,
  countAiUses,
  countFriends,
  countRequests,
  createInvite,
  createUser,
  findUserByGoogleSub,
  findUserById,
  findInvite,
  findOwnMedia,
  finishOnboarding,
  friendshipStatus,
  giveBackAiUse,
  isInviteExpired,
  listFeed,
  listFriends,
  listOpenInvites,
  listRequests,
  listSent,
  MAX_OPEN_INVITES,
  removeFriendship,
  removeMedia,
  sendRecipe,
  setFaceKey,
  setName,
  signUpWithInvite,
  takeAiUse,
  type Invite,
  type Person,
  type User,
} from './db.ts'
import { faceObjectKey, faceVersion, imageType } from './faces.ts'
import { googleKeys, verifyGoogleIdToken } from './google.ts'
import { MAX_MEDIA_BYTES, mediaKind, type MediaKind, mediaObjectKey, mediaType, SNIFF_BYTES } from './media.ts'
import { cleanName, HIDDEN_CHARS, looksEmpty, MAX_CHOSEN_NAME } from './names.ts'
import { clearCookie, endSession, pruneExpiredSessions, readSession, readSessionToken, sessionCookie, startSession } from './session.ts'

type GetKeys = () => Promise<JsonWebKey[]>
type Cors = Record<string, string>
/** Why a request failed, for its log line. Never holds request data. */
type Note = { why?: string }
type Reader = ReadableStreamDefaultReader<Uint8Array>

const LOCAL_HOSTS = ['localhost', '127.0.0.1']
const VITE_ORIGIN = 'http://localhost:5173'
const MAX_CREDENTIAL = 8192
const MAX_INVITE = 100
const MAX_EMAIL = 254
/** The longest name the dev sign-in accepts; like a Google name, it is cleaned and cut to 40 before it is stored. */
const MAX_NAME = 100
const MAX_FACE = 262_144
/** The largest JSON body a route reads, except POST /api/recipes. */
const MAX_BODY = 32_768
/** POST /api/recipes: a payload of up to MAX_PAYLOAD plus up to MAX_RECIPIENTS ids. */
const MAX_SEND_BODY = 65_536
/** The stored recipe payload, as UTF-8 JSON. */
const MAX_PAYLOAD = 32_768
const FEED_PAGE = 30
const MAX_FEED_PAGE = 50
const MAX_TITLE = 100
const MAX_RECIPIENTS = 50
const MAX_RECIPE_TITLE = 80
const MAX_RECIPE_TEXT = 4000
const MAX_STEPS = 8
const MAX_STEP_TEXT = 200
const MAX_INGREDIENTS = 40
const MAX_INGREDIENT_NAME = 80
/** An ingredient's quantity, or its unit. */
const MAX_AMOUNT = 20
const MAX_SERVINGS = 50
const DAILY_AI_PER_USER = 10
/** `<createdAt>.<id>`. 15 digits keeps the time a safe integer. */
const FEED_CURSOR = /^(\d{1,15})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
const FACE_PATH = /^\/api\/faces\/([0-9a-f-]{36})$/
const INVITE_PATH = /^\/api\/invites\/([A-Za-z0-9_-]{22})$/
const INVITE_CODE = /^[A-Za-z0-9_-]{22}$/
/** Any code shape, so a malformed one gets the same invite_needed as an unknown one. */
const USE_INVITE_PATH = /^\/api\/invites\/([^/]+)\/use$/
const FRIEND_PATH = /^\/api\/friends\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/accept)?$/
const MEDIA_PATH = /^\/api\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
/** Anything after /invites/ may be a code, whether or not it matches a route. */
const LOGGED_CODE = /(\/invites\/).+/i
/** Anything after /media/ may be a media key, whether or not it matches a route. */
const LOGGED_MEDIA = /(\/media\/).+/i

const INVITE_NEEDED = { error: 'invite_needed', message: 'You need an invite from a friend to join.' }
const INVITE_EXPIRED = { error: 'invite_expired', message: 'This invite has expired. Ask your friend for a new link.' }
const UNAVAILABLE = { error: 'unavailable', message: 'Sign-in is unavailable right now. Try again in a minute.' }
const NOT_FOUND = { error: 'not_found' }
const SIGNED_OUT = { error: 'signed_out' }
const BAD_NAME = { error: 'bad_name', message: 'A name is 1 to 40 characters.' }
const BAD_IMAGE = { error: 'bad_image', message: 'Send a PNG or WebP image.' }
const TOO_LARGE = { error: 'too_large', message: 'The image is over 256 KB.' }
const AI_FAILED = { error: 'ai_failed', message: 'The AI breakdown is not available right now. Your steps are still here to edit.' }
const AI_UNREADABLE = { error: 'ai_unreadable', message: 'The AI reply could not be used. Your steps are still here to edit.' }
const AI_OFF = { error: 'ai_limit', message: 'AI breakdowns are turned off right now. Your steps are still here to edit.' }
const BAD_MEDIA = { error: 'bad_media', message: 'Send a JPEG, PNG or WebP photo, or an MP4, MOV or WebM video.' }
const MEDIA_TOO_LARGE: Record<MediaKind, { error: string; message: string }> = {
  image: { error: 'too_large', message: `The photo is over ${MAX_MEDIA_BYTES.image / 1_048_576} MB.` },
  video: { error: 'too_large', message: `The video is over ${MAX_MEDIA_BYTES.video / 1_048_576} MB.` },
}
const MISSING_MEDIA = { error: 'bad_media', message: "A step's photo or video could not be found. Attach it again." }
const BAD_RECIPIENTS = { error: 'bad_recipients', message: 'You can send a recipe only to your friends.' }
const TOO_MANY_INVITES = { error: 'too_many_invites', message: `You have ${MAX_OPEN_INVITES} open invites. Cancel one to make another.` }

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
  const note: Note = {}
  try {
    res = await dispatch(req, url, env, now, getKeys, { local, devAuth, secure, allowed, cors, note })
  } catch (e) {
    // With the CORS headers, so the app can read the failure instead of seeing a network error.
    res = json(500, { error: 'server' }, cors)
    // Only D1 or logic errors get here: body and token parse errors are caught where they happen
    // and answered as 4xx, so no request data reaches the log.
    note.why = e instanceof Error ? `${e.name}: ${e.message}` : 'unknown error'
  }
  // Method, path, status, timing and why it failed: never an email, name, token, cookie, invite code or media key.
  const path = url.pathname.replace(LOGGED_CODE, '$1<redacted>').replace(LOGGED_MEDIA, '$1<redacted>')
  console.log(JSON.stringify({ method: req.method, path, status: res.status, ms: Date.now() - started, ...(note.why ? { why: note.why } : {}) }))
  return res
}

async function dispatch(
  req: Request,
  url: URL,
  env: Env,
  now: number,
  getKeys: GetKeys,
  { local, devAuth, secure, allowed, cors, note }: { local: boolean; devAuth: boolean; secure: boolean; allowed: boolean; cors: Cors; note: Note },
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
  if (route === 'POST /api/dev-feed-item' && devAuth && local) return devFeedItem(req, env, now, cors)
  if (route === 'GET /api/feed') return feed(req, url, env, now, cors)
  if (route === 'POST /api/breakdown') return breakdown(req, env, now, cors, note)
  if (route === 'POST /api/media') return uploadMedia(req, env, now, cors)
  const mediaItem = req.method === 'DELETE' ? MEDIA_PATH.exec(url.pathname) : null
  if (mediaItem) return dropMedia(req, env, now, mediaItem[1]!, cors)
  if (route === 'POST /api/recipes') return sendToFriends(req, env, now, cors)
  if (route === 'POST /api/me/name') return changeName(req, env, now, cors, false)
  if (route === 'POST /api/me/onboarded') return changeName(req, env, now, cors, true)
  if (route === 'POST /api/me/face') return uploadFace(req, env, now, cors)
  if (route === 'DELETE /api/me/face') return removeFace(req, env, now, cors)
  const face = req.method === 'GET' ? FACE_PATH.exec(url.pathname) : null
  if (face) return serveFace(req, env, now, face[1]!, cors)
  if (route === 'GET /api/friends') return friendsPage(req, env, now, cors)
  if (route === 'POST /api/invites') return makeInvite(req, env, now, cors)
  const useInvite = req.method === 'POST' ? USE_INVITE_PATH.exec(url.pathname) : null
  if (useInvite) return openInvite(req, env, now, useInvite[1]!, cors)
  const invite = req.method === 'DELETE' ? INVITE_PATH.exec(url.pathname) : null
  if (invite) return dropInvite(req, env, now, invite[1]!, cors)
  const friend = FRIEND_PATH.exec(url.pathname)
  if (friend && req.method === 'POST' && friend[2]) return acceptFriend(req, env, now, friend[1]!, cors)
  if (friend && req.method === 'DELETE' && !friend[2]) return dropFriend(req, env, now, friend[1]!, cors)
  return json(404, NOT_FOUND, cors)
}

async function googleSignIn(req: Request, env: Env, now: number, getKeys: GetKeys, secure: boolean, cors: Cors): Promise<Response> {
  const body = await readBody(req, cors)
  if (body instanceof Response) return body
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
  const body = await readBody(req, cors)
  if (body instanceof Response) return body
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
  if (!user) return json(403, invite && (await isInviteExpired(env.DB, invite, now)) ? INVITE_EXPIRED : INVITE_NEEDED, cors)
  await pruneExpiredSessions(env.DB, user.id, now)
  const token = await startSession(env.DB, user.id, now)
  return json(200, { user: await ownUser(env.DB, user) }, { ...cors, 'Set-Cookie': sessionCookie(token, secure) })
}

/**
 * An existing user is signed in as they are. From someone else's open invite, with no friendship row
 * for the pair, they also spend it and ask its owner to be friends; otherwise the invite stays open.
 * A new user needs to be the owner or hold an open invite, which they spend and which asks its owner to be friends.
 * The Google name is cleaned before it is stored.
 */
async function admit(env: Env, who: { googleSub: string; email: string; name: string }, invite: string | undefined, now: number): Promise<User | null> {
  const existing = await findUserByGoogleSub(env.DB, who.googleSub)
  if (existing) {
    if (invite) await befriendWithInvite(env.DB, existing.id, invite, now)
    return existing
  }
  const fresh = { ...who, name: cleanName(who.name) }
  const owner = env.OWNER_EMAIL?.trim().toLowerCase()
  if (owner && who.email.toLowerCase() === owner) return adoptOnRace(env.DB, who.googleSub, () => createUser(env.DB, fresh, now))
  if (!invite) return null
  return adoptOnRace(env.DB, who.googleSub, () => signUpWithInvite(env.DB, fresh, invite, now))
}

/**
 * Two first sign-ins of one account can both get here. The one that loses signs in to the account the
 * other made: its insert either fails on UNIQUE(google_sub), or (when both used one invite) finds the
 * invite spent and returns null. Either way the account is looked up again.
 */
async function adoptOnRace(db: D1Database, googleSub: string, create: () => Promise<User | null>): Promise<User | null> {
  try {
    const user = await create()
    if (user) return user
  } catch (e) {
    if (!(e instanceof Error && e.message.includes('UNIQUE constraint failed: users.google_sub'))) throw e
  }
  return findUserByGoogleSub(db, googleSub)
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
  const body = await readBody(req, cors)
  if (body instanceof Response) return body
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
    await deleteObject(env, key, `faces/${user.id}`)
    throw e
  }
  if (old) await deleteObject(env, old, `faces/${user.id}`)
  return json(200, { user: await ownUser(env.DB, { ...user, faceKey: key }) }, cors)
}

async function removeFace(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const old = await setFaceKey(env.DB, user.id, null)
  if (old) await deleteObject(env, old, `faces/${user.id}`)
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

/**
 * Best effort: a leftover object costs storage, not privacy. Logs only `prefix`, the object's folder and
 * owner (`faces/<userId>` or `media/<userId>`), never the key or bytes.
 */
async function deleteObject(env: Env, key: string, prefix: string): Promise<void> {
  try {
    await env.MEDIA.delete(key)
  } catch (e) {
    console.error(JSON.stringify({ why: 'R2 delete failed', prefix, error: e instanceof Error ? e.name : 'unknown' }))
  }
}

/** The body, or null once it passes `max` bytes. */
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  return req.body ? readAll(req.body.getReader(), max) : new Uint8Array()
}

/**
 * `chunks` and the rest of the stream as one array, or null once it passes `max` bytes. Counts bytes as
 * they stream in and stops reading there, so a missing or wrong Content-Length cannot make the Worker
 * hold more than `max` plus one chunk.
 */
async function readAll(reader: Reader, max: number, chunks: Uint8Array[] = []): Promise<Uint8Array | null> {
  let size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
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
  return concat(chunks, size)
}

/** Reads until at least `min` bytes have come or the stream ends, and returns them as one array. */
async function readHead(reader: Reader, min: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < min) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
  }
  return concat(chunks, size)
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

async function friendsPage(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const [friends, requests, sent, invites] = await Promise.all([
    listFriends(env.DB, user.id),
    listRequests(env.DB, user.id),
    listSent(env.DB, user.id),
    listOpenInvites(env.DB, user.id, now),
  ])
  return json(
    200,
    { friends: friends.map(publicUser), requests: requests.map(notFriend), sent: sent.map(notFriend), invites: invites.map(ownInvite) },
    cors,
  )
}

/**
 * POST /api/invites/:code/use: a signed-in person opens someone's invite link. With no friendship row
 * for the pair, the link is spent and its owner gets a request (the same batch as sign-in uses). A pair
 * that already has a row, or the person's own link, leaves it open. A link the caller spent answers
 * with where the pair stands now. Unknown, cancelled, malformed and someone else's used codes all get
 * the same invite_needed.
 */
async function openInvite(req: Request, env: Env, now: number, code: string, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  if (!INVITE_CODE.test(code)) return json(403, INVITE_NEEDED, cors)
  const requested = await befriendWithInvite(env.DB, user.id, code, now)
  const invite = await findInvite(env.DB, code)
  if (!invite) return json(403, INVITE_NEEDED, cors)
  if (!requested && invite.ownerId === user.id) return json(200, { result: 'own' }, cors)
  // Reopening your own spent link (a lost reply, a second tab) is not a dead link.
  const spentByCaller = invite.usedBy === user.id
  if (!requested && !spentByCaller && invite.usedAt !== null) return json(403, INVITE_NEEDED, cors)
  if (!requested && !spentByCaller && invite.expiresAt <= now) return json(403, INVITE_EXPIRED, cors)
  const owner = await findUserById(env.DB, invite.ownerId)
  if (!owner) return json(403, INVITE_NEEDED, cors)
  if (requested) return json(200, { result: 'requested', to: notFriend(owner) }, cors)
  const status = await friendshipStatus(env.DB, user.id, owner.id)
  if (!status) return json(403, INVITE_NEEDED, cors)
  return json(200, { result: 'already', status, to: status === 'accepted' ? publicUser(owner) : notFriend(owner) }, cors)
}

/** POST /api/invites `{name}`: the name of the person the link is for. */
async function makeInvite(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const body = await readBody(req, cors)
  if (body instanceof Response) return body
  const name = chosenName(body.name)
  if (!name) return json(400, BAD_NAME, cors)
  const invite = await createInvite(env.DB, user.id, name, now)
  if (!invite) return json(429, TOO_MANY_INVITES, cors)
  return json(201, { invite: ownInvite(invite) }, cors)
}

/** Only an open invite of the caller's: a used, expired or foreign code is the same 404 as an unknown one. */
async function dropInvite(req: Request, env: Env, now: number, code: string, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const open = (await listOpenInvites(env.DB, user.id, now)).some((invite) => invite.code === code)
  if (!open || !(await cancelInvite(env.DB, user.id, code))) return json(404, NOT_FOUND, cors)
  return new Response(null, { status: 204, headers: cors })
}

async function acceptFriend(req: Request, env: Env, now: number, otherId: string, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  if (!(await acceptRequest(env.DB, user.id, otherId, now))) return json(404, NOT_FOUND, cors)
  const friend = await findUserById(env.DB, otherId)
  return friend ? json(200, { friend: publicUser(friend) }, cors) : json(404, NOT_FOUND, cors)
}

/** Declines a request or removes a friend. The pair's row is found from the caller's id, so no one else's can be touched. */
async function dropFriend(req: Request, env: Env, now: number, otherId: string, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  if (!(await removeFriendship(env.DB, user.id, otherId))) return json(404, NOT_FOUND, cors)
  return new Response(null, { status: 204, headers: cors })
}

/** GET /api/feed?before=<createdAt>.<id>&limit=30. One row past the page says whether there is a next one. */
async function feed(req: Request, url: URL, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const cursor = url.searchParams.get('before')
  const match = cursor === null ? null : FEED_CURSOR.exec(cursor)
  if (cursor !== null && !match) return json(400, { error: 'bad_request', message: 'The before cursor is not valid.' }, cors)
  const before = match ? { createdAt: Number(match[1]), id: match[2]! } : undefined
  const asked = Number(url.searchParams.get('limit') || FEED_PAGE)
  const limit = Number.isInteger(asked) ? Math.min(Math.max(asked, 1), MAX_FEED_PAGE) : FEED_PAGE

  const rows = await listFeed(env.DB, user.id, { before, limit: limit + 1 })
  const items = rows.slice(0, limit)
  const last = rows.length > limit ? items[items.length - 1] : undefined
  const next = last ? `${last.createdAt}.${last.id}` : null
  return json(200, { items: items.map((item) => ({ ...item, sender: publicUser(item.sender) })), next }, cors)
}

/** Local testing only, until sharing a recipe writes the feed. The route table checks DEV_AUTH and the host first. */
async function devFeedItem(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const body = await readBody(req, cors)
  if (body instanceof Response) return body
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const count = body.recipientCount
  if (!title || title.length > MAX_TITLE || typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_RECIPIENTS) {
    return badRequest(cors)
  }
  await addFeedItem(env.DB, user.id, title, count, now)
  return new Response(null, { status: 201, headers: cors })
}

/**
 * POST /api/breakdown `{title, text}`: the recipe as AI-written steps. The order of the checks keeps a
 * person at their limit away from the site cap, and counts a use only when OpenAI is about to be called.
 * A failed OpenAI call gives the use back; an unusable reply keeps it.
 */
async function breakdown(req: Request, env: Env, now: number, cors: Cors, note: Note): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const body = await readBody(req, cors)
  if (body instanceof Response) return body
  // Both are measured after trimming on purpose, unlike text(): padding does not count against the limits.
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const recipe = typeof body.text === 'string' ? body.text.trim() : ''
  if (!title || title.length > MAX_RECIPE_TITLE || !recipe || recipe.length > MAX_RECIPE_TEXT) return badRequest(cors)

  const busy = await visitorLimit(env, 'ai', req.headers.get('CF-Connecting-IP') ?? 'unknown', cors)
  if (busy) return busy
  const day = new Date(now).toISOString().slice(0, 10)
  const limit = dailyAiPerUser(env)
  if (limit === 0) return json(429, AI_OFF, cors)
  const atLimit = () =>
    json(429, { error: 'ai_limit', message: `You've used today's ${limit} AI breakdowns. Your steps are still here to edit.` }, cors)
  if ((await countAiUses(env.DB, user.id, day)) >= limit) return atLimit()
  const capped = await siteCap(env, 'ai', cors)
  if (capped) return capped
  if (!(await takeAiUse(env.DB, user.id, day, limit))) return atLimit()

  const prompt = breakdownPrompt(title, recipe)
  try {
    const reply = await callOpenAI<unknown>(env, prompt.system, prompt.user, BREAKDOWN_SCHEMA)
    return json(200, { steps: checkBreakdown(reply) }, cors)
  } catch (e) {
    if (!(e instanceof UnreadableError || e instanceof UpstreamError)) throw e
    // These messages hold an error name, an HTTP status or a fixed phrase: never the recipe or the reply.
    note.why = `${e.name}: ${e.message}`
    // OpenAI answered and was paid, and the recipe may be written to get such replies: the use counts.
    if (e instanceof UnreadableError) return json(502, AI_UNREADABLE, cors)
    // OpenAI failed, so the call costs the person none of their uses.
    await giveBackAiUse(env.DB, user.id, day)
    return json(502, AI_FAILED, cors)
  }
}

/** 10 unless DAILY_AI_PER_USER is a whole number. 0 turns AI breakdowns off. */
function dailyAiPerUser(env: Env): number {
  const n = Number(env.DAILY_AI_PER_USER || DAILY_AI_PER_USER)
  return Number.isInteger(n) && n >= 0 ? n : DAILY_AI_PER_USER
}

/**
 * POST /api/media with a step's raw photo or video as the body. Nothing reaches R2 until the declared
 * type, the size cap for its kind and the magic bytes pass. The row is written after the object, which is
 * deleted again if the row cannot be saved. The app only ever sees the uuid at the end of the R2 key.
 */
async function uploadMedia(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const declared = req.headers.get('Content-Type')?.split(';')[0]!.trim().toLowerCase() ?? ''
  const kind = mediaKind(declared)
  if (!kind || !req.body) return json(415, BAD_MEDIA, cors)
  const max = MAX_MEDIA_BYTES[kind]
  const length = declaredLength(req)
  if (length !== null && length > max) return json(413, MEDIA_TOO_LARGE[kind], cors)

  const reader: Reader = req.body.getReader()
  const head = await readHead(reader, SNIFF_BYTES)
  if (head.byteLength > (length ?? max)) {
    await reader.cancel()
    return json(413, MEDIA_TOO_LARGE[kind], cors)
  }
  if (mediaType(head)?.contentType !== declared) {
    await reader.cancel()
    return json(415, BAD_MEDIA, cors)
  }

  const id = crypto.randomUUID()
  const key = mediaObjectKey(user.id, id)
  const bytes = await storeBody(env, key, declared, reader, head, length, max)
  if (bytes === null) return json(413, MEDIA_TOO_LARGE[kind], cors)
  try {
    await addMedia(env.DB, { key, ownerId: user.id, kind, contentType: declared, bytes }, now)
  } catch (e) {
    await deleteObject(env, key, `media/${user.id}`)
    throw e
  }
  return json(201, { media: { key: id, type: kind } }, cors)
}

/** The body passed its cap or its declared length. */
class TooLarge extends Error {}

/** The Content-Length, or null when it is missing or not a plain number. */
function declaredLength(req: Request): number | null {
  const header = req.headers.get('Content-Length')
  return header !== null && /^\d+$/.test(header) ? Number(header) : null
}

/**
 * Stores the body in R2, starting with `head`, the bytes already read for the magic-byte check. With a
 * Content-Length the bytes stream straight through, so a 25 MB video is never held in memory: R2 needs a
 * stream of known length, which FixedLengthStream gives, and it errors on more or fewer bytes than that.
 * Without a Content-Length the body is read into memory first, up to `max`. Returns the size stored, or
 * null, with nothing stored, once the body passes `max` or its declared length.
 */
async function storeBody(
  env: Env,
  key: string,
  contentType: string,
  reader: Reader,
  head: Uint8Array,
  length: number | null,
  max: number,
): Promise<number | null> {
  const options = { httpMetadata: { contentType } }
  if (length === null) {
    const bytes = await readAll(reader, max, [head])
    if (!bytes) return null
    await env.MEDIA.put(key, bytes, options)
    return bytes.byteLength
  }
  const { readable, writable } = new FixedLengthStream(length)
  const [put, pumped] = await Promise.allSettled([
    env.MEDIA.put(key, readable, options).catch((e: unknown) => {
      // A put that fails before reading would leave the pump waiting for a reader: cancelling the stream stops it.
      readable.cancel(e).catch(() => {})
      throw e
    }),
    pump(reader, head, writable.getWriter(), length),
  ])
  // The pump errors the stream before any byte past `length`, so R2 stores nothing.
  if (pumped.status === 'rejected' && pumped.reason instanceof TooLarge) return null
  if (put.status === 'rejected') throw put.reason
  if (pumped.status === 'rejected') throw pumped.reason
  return length
}

/** Writes `head` and then the rest of the body to `writer`, and closes it. Throws TooLarge past `limit` bytes. */
async function pump(reader: Reader, head: Uint8Array, writer: WritableStreamDefaultWriter<ArrayBufferView>, limit: number): Promise<void> {
  try {
    let size = head.byteLength
    await writer.write(head)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new TooLarge()
      await writer.write(value)
    }
    await writer.close()
  } catch (e) {
    // Error both ends: R2 gives up on the object, and the rest of the body is not read.
    await Promise.allSettled([writer.abort(e), reader.cancel()])
    throw e
  }
}

/** DELETE /api/media/:id: the owner takes back an upload that no recipe uses yet. Anything else is the same 404. */
async function dropMedia(req: Request, env: Env, now: number, id: string, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const key = mediaObjectKey(user.id, id)
  // The row goes first, in one statement that a send cannot slip into; a leftover object only costs storage.
  if (!(await removeMedia(env.DB, user.id, key))) return json(404, NOT_FOUND, cors)
  await deleteObject(env, key, `media/${user.id}`)
  return new Response(null, { status: 204, headers: cors })
}

/**
 * POST /api/recipes `{title, ingredients, steps, servings?, recipientIds}`. Every check runs before any
 * write: the limits (bad_recipe), then that each recipient is an accepted friend (bad_recipients), then
 * that each step's file is the sender's upload of the stated kind (bad_media). One batch then writes a
 * recipe row per recipient, the feed item and the media links, so a refused or failed send leaves nothing.
 */
async function sendToFriends(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const body = await readBody(req, cors, MAX_SEND_BODY)
  if (body instanceof Response) return body
  const send = readSend(body)
  if (typeof send === 'string') return json(400, { error: 'bad_recipe', message: send }, cors)

  const wanted = new Set(send.recipientIds)
  const recipients = (await listFriends(env.DB, user.id)).filter((friend) => wanted.has(friend.id))
  if (recipients.length !== wanted.size) return json(400, BAD_RECIPIENTS, cors)
  const attached = send.recipe.steps.flatMap(({ media }) => (media ? [{ key: mediaObjectKey(user.id, media.key), type: media.type }] : []))
  const keys = [...new Set(attached.map(({ key }) => key))]
  const kinds = new Map((await findOwnMedia(env.DB, user.id, keys)).map(({ key, kind }) => [key, kind]))
  if (!attached.every(({ key, type }) => kinds.get(key) === type)) return json(400, MISSING_MEDIA, cors)

  await sendRecipe(env.DB, { senderId: user.id, title: send.recipe.title, payload: send.payload, recipientIds: send.recipientIds, mediaKeys: keys }, now)
  return json(201, { sentTo: recipients.map(publicUser) }, cors)
}

type SentStep = { text: string; action: (typeof STEP_ACTIONS)[number]; media?: { key: string; type: MediaKind } }
type Ingredient = { name: string; qty: string; unit: string }
type Send = { recipe: { title: string; steps: SentStep[]; ingredients: Ingredient[]; servings?: number }; payload: string; recipientIds: string[] }

/**
 * The recipe as it will be stored, holding only the checked fields, trimmed, with its payload JSON and who
 * it goes to; or the message naming the first field past a limit. Lengths count UTF-16 units after trimming.
 */
function readSend(body: Record<string, unknown>): Send | string {
  const title = trimmed(body.title, 1, MAX_RECIPE_TITLE)
  if (title === null) return `The title is 1 to ${MAX_RECIPE_TITLE} characters.`

  if (!Array.isArray(body.ingredients) || body.ingredients.length > MAX_INGREDIENTS) return `Ingredients are a list of at most ${MAX_INGREDIENTS} rows.`
  const ingredients: Ingredient[] = []
  for (const row of body.ingredients) {
    const { name, qty, unit } = fields(row)
    const checked = { name: trimmed(name, 1, MAX_INGREDIENT_NAME), qty: trimmed(qty, 0, MAX_AMOUNT), unit: trimmed(unit, 0, MAX_AMOUNT) }
    if (checked.name === null || checked.qty === null || checked.unit === null) {
      return `Each ingredient name is 1 to ${MAX_INGREDIENT_NAME} characters, with a quantity and unit of at most ${MAX_AMOUNT}.`
    }
    ingredients.push({ name: checked.name, qty: checked.qty, unit: checked.unit })
  }

  if (!Array.isArray(body.steps) || body.steps.length < 1 || body.steps.length > MAX_STEPS) return `A recipe has 1 to ${MAX_STEPS} steps.`
  const steps: SentStep[] = []
  for (const item of body.steps) {
    const step = fields(item)
    const text = trimmed(step.text, 1, MAX_STEP_TEXT)
    if (text === null) return `Each step is 1 to ${MAX_STEP_TEXT} characters.`
    const action = STEP_ACTIONS.find((known) => known === step.action)
    if (!action) return 'Each step needs an action from the list.'
    if (step.media === undefined || step.media === null) {
      steps.push({ text, action })
      continue
    }
    const { key, type } = fields(step.media)
    if (typeof key !== 'string' || (type !== 'image' && type !== 'video')) return "A step's media needs the key of an upload and a type, image or video."
    steps.push({ text, action, media: { key, type } })
  }

  const servings = body.servings ?? undefined
  if (servings !== undefined && (typeof servings !== 'number' || !Number.isInteger(servings) || servings < 1 || servings > MAX_SERVINGS)) {
    return `Servings is a whole number from 1 to ${MAX_SERVINGS}.`
  }

  const ids = body.recipientIds
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_RECIPIENTS || !ids.every((id) => typeof id === 'string') || new Set(ids).size !== ids.length) {
    return `Send to 1 to ${MAX_RECIPIENTS} different friends.`
  }

  const recipe = { title, steps, ingredients, ...(servings === undefined ? {} : { servings }) }
  const payload = JSON.stringify(recipe)
  if (new TextEncoder().encode(payload).byteLength > MAX_PAYLOAD) return `The recipe is over ${MAX_PAYLOAD / 1024} KB.`
  return { recipe, payload, recipientIds: ids as string[] }
}

/** An invite as its owner sees it. Never shown to anyone else. */
function ownInvite({ code, inviteeName, createdAt, expiresAt }: Invite): { code: string; name: string; createdAt: number; expiresAt: number } {
  return { code, name: inviteeName, createdAt, expiresAt }
}

/** All any response says about another user: never their email, Google id or R2 key. */
function publicUser(user: Person): { id: string; name: string; faceKey: string | null } {
  return { id: user.id, name: user.name, faceKey: faceVersion(user.faceKey) }
}

/** Someone who is not an accepted friend: faces are served only to friends, so no face version. */
function notFriend(user: Person): ReturnType<typeof publicUser> {
  return { id: user.id, name: user.name, faceKey: null }
}

/** The signed-in user's view of themselves: the public fields plus what the app needs to route them. */
async function ownUser(
  db: D1Database,
  user: User,
): Promise<ReturnType<typeof publicUser> & { onboarded: boolean; friendsCount: number; requestCount: number }> {
  const [friendsCount, requestCount] = await Promise.all([countFriends(db, user.id), countRequests(db, user.id)])
  return { ...publicUser(user), onboarded: user.onboardedAt !== null, friendsCount, requestCount }
}

/** The body as a JSON object, or the answer to send back: 413 past `max` bytes (before any parsing), 400 for anything else. */
async function readBody(req: Request, cors: Cors, max = MAX_BODY): Promise<Record<string, unknown> | Response> {
  try {
    const bytes = await readCapped(req, max)
    if (!bytes) return json(413, { error: 'too_large', message: `The request is over ${max / 1024} KB.` }, cors)
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : badRequest(cors)
  } catch {
    return badRequest(cors)
  }
}

/** A non-blank string up to `max` characters, or null. */
function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() !== '' && value.length <= max ? value.trim() : null
}

/** A string trimmed to `min` to `max` characters, or null. Unlike text(), it measures after trimming. */
function trimmed(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim()
  return s.length >= min && s.length <= max ? s : null
}

/** A value's fields when it is a plain object, or none. */
function fields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** A name the user typed: trimmed, 1 to MAX_CHOSEN_NAME characters, something visible, no hidden characters, or null. */
function chosenName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return !looksEmpty(name) && name.length <= MAX_CHOSEN_NAME && !HIDDEN_CHARS.test(name) ? name : null
}

/** undefined when absent, false when present but not acceptable. */
function optionalText(value: unknown, max: number): string | undefined | false {
  if (value === undefined || value === null || value === '') return undefined
  return text(value, max) ?? false
}

function badRequest(cors: Cors): Response {
  return json(400, { error: 'bad_request', message: 'Send the fields this route needs as a JSON object.' }, cors)
}
