/** The social app's /api routes: Google sign-in, invite-only sign-up, sessions, the local dev sign-in, names, onboarding, faces, invites, friends, the feed, the AI breakdown, step media, sending recipes, and the inbox and opening them. */

import { MAX_RECIPE_TEXT, MAX_RECIPE_TITLE, MAX_RECIPIENTS } from '../../../src/social/send/limits.ts'
import type { Env } from '../env.ts'
import { siteCap, visitorLimit } from '../caps.ts'
import { UnreadableError, UpstreamError } from '../errors.ts'
import { json } from '../http.ts'
import { callOpenAI } from '../openai.ts'
import { BREAKDOWN_SCHEMA, breakdownPrompt, checkBreakdown } from './breakdown.ts'
import {
  acceptRequest,
  addFeedItem,
  addMedia,
  areFriends,
  befriendWithInvite,
  bytesUploadedSince,
  cancelInvite,
  countAiUses,
  countFriends,
  countRequests,
  createInvite,
  createUser,
  findUserByGoogleSub,
  findUserById,
  findFeedSender,
  findGrant,
  findInvite,
  findOwnMedia,
  finishOnboarding,
  friendshipStatus,
  giveBackAiUse,
  isInviteExpired,
  listFeed,
  listFriends,
  listInbox,
  listOpenInvites,
  listRequests,
  listSent,
  MAX_OPEN_INVITES,
  openRecipe,
  recipientsSentSince,
  removeFriendship,
  removeMedia,
  sendRecipe,
  setFaceKey,
  setName,
  signUpWithInvite,
  takeAiUse,
  type Invite,
  type Person,
  type Sender,
  type User,
} from './db.ts'
import { declaredLength, readCapped, readHead, type Reader } from './body.ts'
import { faceObjectKey, faceVersion, imageType } from './faces.ts'
import { googleKeys, verifyGoogleIdToken } from './google.ts'
import { deleteObject, MAX_MEDIA_BYTES, mediaKind, type MediaKind, mediaObjectKey, mediaType, SNIFF_BYTES, storeBody } from './media.ts'
import { cleanName, HIDDEN_CHARS, looksEmpty, MAX_CHOSEN_NAME } from './names.ts'
import { readSend, type SentRecipe } from './recipe.ts'
import { clearCookie, endSession, pruneExpiredSessions, readSession, readSessionToken, sessionCookie, startSession } from './session.ts'

type GetKeys = () => Promise<JsonWebKey[]>
type Cors = Record<string, string>
/** Why a request failed, for its log line. Never holds request data. */
type Note = { why?: string }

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
const FEED_PAGE = 30
const MAX_FEED_PAGE = 50
const MAX_TITLE = 100
const DAILY_AI_PER_USER = 10
/**
 * Per person, in any 24 hours. Soft caps: uploads and sends already in flight are not counted, so a burst of
 * parallel requests can go past 200 MB or 100 recipients.
 */
const DAILY_UPLOAD_BYTES = 200 * 1024 * 1024
const DAILY_RECIPIENTS = 100
const DAY_MS = 24 * 60 * 60 * 1000
/** `<createdAt>.<id>`. 15 digits keeps the time a safe integer. */
const FEED_CURSOR = /^(\d{1,15})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
const FACE_PATH = /^\/api\/faces\/([0-9a-f-]{36})$/
const INVITE_PATH = /^\/api\/invites\/([A-Za-z0-9_-]{22})$/
const INVITE_CODE = /^[A-Za-z0-9_-]{22}$/
/** Any code shape, so a malformed one gets the same invite_needed as an unknown one. */
const USE_INVITE_PATH = /^\/api\/invites\/([^/]+)\/use$/
const FRIEND_PATH = /^\/api\/friends\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/accept)?$/
const OPEN_PATH = /^\/api\/recipes\/([^/]+)\/open$/
const MEDIA_PATH = /^\/api\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
/** Anything after /invites/ may be a code, whether or not it matches a route. */
const LOGGED_CODE = /(\/invites\/).+/i
/** Anything after /media/ may be a media key, whether or not it matches a route. */
const LOGGED_MEDIA = /(\/media\/).+/i

const INVITE_NEEDED = { error: 'invite_needed', message: 'You need an invite from a friend to join.' }
const INVITE_EXPIRED = { error: 'invite_expired', message: 'This invite has expired. Ask your friend for a new link.' }
const UNAVAILABLE = { error: 'unavailable', message: 'Sign-in is unavailable right now. Try again in a minute.' }
const NOT_FOUND = { error: 'not_found' }
/** Every refused open, so the answer never says whether a recipe exists. */
const GONE = { error: 'gone', message: "This recipe was already watched or isn't yours." }
const SIGNED_OUT = { error: 'signed_out' }
const BAD_NAME = { error: 'bad_name', message: 'A name is 1 to 40 characters.' }
const BAD_IMAGE = { error: 'bad_image', message: 'Send a PNG or WebP image.' }
const TOO_LARGE = { error: 'too_large', message: 'The image is over 256 KB.' }
const LENGTH_REQUIRED = { error: 'length_required', message: 'The upload needs a Content-Length.' }
const AI_FAILED = { error: 'ai_failed', message: 'The AI breakdown is not available right now. Your steps are still here to edit.' }
const AI_UNREADABLE = { error: 'ai_unreadable', message: 'The AI reply could not be used. Your steps are still here to edit.' }
const AI_OFF = { error: 'ai_limit', message: 'AI breakdowns are turned off right now. Your steps are still here to edit.' }
const UPLOAD_LIMIT = { error: 'upload_limit', message: "You've uploaded 200 MB today. Try again tomorrow." }
const SEND_LIMIT = { error: 'send_limit', message: "You've sent 100 recipes today. Try again tomorrow." }
const BAD_MEDIA = { error: 'bad_media', message: 'Send a JPEG, PNG or WebP photo, or an MP4, MOV or WebM video.' }
const MEDIA_TOO_LARGE: Record<MediaKind, { error: string; message: string }> = {
  image: { error: 'too_large', message: `The photo is over ${MAX_MEDIA_BYTES.image / 1_048_576} MB.` },
  video: { error: 'too_large', message: `The video is over ${MAX_MEDIA_BYTES.video / 1_048_576} MB.` },
}
const MISSING_MEDIA = { error: 'bad_media', message: "A step's photo or video could not be found. Attach it again." }
const ID_TAKEN = { error: 'bad_recipe', message: 'That recipe could not be sent. Try again.' }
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
  const mediaItem = MEDIA_PATH.exec(url.pathname)
  if (mediaItem && req.method === 'GET') return serveMedia(req, env, now, mediaItem[1]!, cors)
  if (mediaItem && req.method === 'DELETE') return dropMedia(req, env, now, mediaItem[1]!, cors)
  if (route === 'POST /api/recipes') return sendToFriends(req, env, now, cors)
  if (route === 'GET /api/inbox') return inbox(req, env, now, cors)
  const opened = req.method === 'POST' ? OPEN_PATH.exec(url.pathname) : null
  if (opened) return openSent(req, env, now, opened[1]!, cors)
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
 * GET /api/media/:id?g=<token>: a step file, for the viewer the grant was made for. Without a live grant of
 * the viewer's for this file, every request gets the same 404, so the answer never says whether a file exists.
 * A Range request gets that part of the file; one past the end answers 416 from the stored size, before R2 is read.
 */
async function serveMedia(req: Request, env: Env, now: number, id: string, cors: Cors): Promise<Response> {
  const viewer = await readSession(env.DB, req.headers.get('Cookie'), now)
  const token = new URL(req.url).searchParams.get('g')
  const grant = viewer && token ? await findGrant(env.DB, token, viewer.id, now) : null
  if (!grant?.mediaKey.endsWith(`/${id}`)) return json(404, NOT_FOUND, cors)

  const size = grant.bytes
  const range = byteRange(req.headers.get('Range'), size)
  const headers = {
    ...cors,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, no-store',
    'Accept-Ranges': 'bytes',
  }
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })

  const object = await env.MEDIA.get(grant.mediaKey, range ? { range: range.r2 } : undefined)
  if (!object) return json(404, NOT_FOUND, cors)
  return new Response(object.body, {
    status: range ? 206 : 200,
    headers: {
      ...headers,
      'Content-Type': grant.contentType,
      'Content-Length': String(range ? range.end - range.start + 1 : size),
      ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${size}` } : {}),
    },
  })
}

/**
 * The one range a Range header asks of a file of `size` bytes: `bytes=a-b`, `bytes=a-` or `bytes=-n`. Null means
 * send the whole file, which RFC 9110 allows for a header that is malformed or asks for several ranges.
 */
function byteRange(header: string | null, size: number): { start: number; end: number; r2: R2Range } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match) return null
  const [, first, last] = match
  if (!first) {
    if (!last) return null
    const suffix = Math.min(Number(last), size)
    return suffix ? { start: size - suffix, end: size - 1, r2: { suffix } } : 'unsatisfiable'
  }
  const start = Number(first)
  if (last && Number(last) < start) return null
  if (start >= size) return 'unsatisfiable'
  const end = last ? Math.min(Number(last), size - 1) : size - 1
  return { start, end, r2: { offset: start, length: end - start + 1 } }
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
 * type, the Content-Length (required, within the cap for its kind and within what is left of the day's
 * uploads) and the magic bytes pass. The row is written after the object, which is deleted again if the
 * row cannot be saved. The app only ever sees the uuid at the end of the R2 key.
 */
async function uploadMedia(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const declared = req.headers.get('Content-Type')?.split(';')[0]!.trim().toLowerCase() ?? ''
  const kind = mediaKind(declared)
  if (!kind) return json(415, BAD_MEDIA, cors)
  const length = declaredLength(req)
  if (length === null) return json(411, LENGTH_REQUIRED, cors)
  if (length > MAX_MEDIA_BYTES[kind]) return json(413, MEDIA_TOO_LARGE[kind], cors)
  if ((await bytesUploadedSince(env.DB, user.id, now - DAY_MS)) + length > DAILY_UPLOAD_BYTES) return json(429, UPLOAD_LIMIT, cors)
  if (!req.body) return json(415, BAD_MEDIA, cors)

  const reader: Reader = req.body.getReader()
  const head = await readHead(reader, SNIFF_BYTES)
  if (mediaType(head)?.contentType !== declared) {
    await reader.cancel()
    return json(415, BAD_MEDIA, cors)
  }
  reader.releaseLock()

  const id = crypto.randomUUID()
  const key = mediaObjectKey(user.id, id)
  await storeBody(env, key, declared, head, req.body, length)
  try {
    await addMedia(env.DB, { key, ownerId: user.id, kind, contentType: declared, bytes: length }, now)
  } catch (e) {
    await deleteObject(env, key, `media/${user.id}`)
    throw e
  }
  return json(201, { media: { key: id, type: kind } }, cors)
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
 * POST /api/recipes `{id, title, ingredients, steps, servings?, recipientIds}`. `id` is the app's own for
 * this send: the same id from the same sender is a retry, answered as sent without writing. Otherwise every
 * check runs before any write: the limits (bad_recipe), then that each recipient is an accepted friend
 * (bad_recipients), then that each step's file is the sender's upload of the stated kind (bad_media), then
 * that the send fits in the day's recipients (send_limit). One batch then writes a recipe row per
 * recipient, the feed item and the media links, so a refused or failed send leaves nothing.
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
  const sent = () => json(201, { sentTo: recipients.map(publicUser) }, cors)
  const sender = await findFeedSender(env.DB, send.id)
  if (sender !== null) return sender === user.id ? sent() : json(400, ID_TAKEN, cors)
  if (recipients.length !== wanted.size) return json(400, BAD_RECIPIENTS, cors)
  const attached = send.recipe.steps.flatMap(({ media }) => (media ? [{ key: mediaObjectKey(user.id, media.key), type: media.type }] : []))
  const keys = [...new Set(attached.map(({ key }) => key))]
  const kinds = new Map((await findOwnMedia(env.DB, user.id, keys)).map(({ key, kind }) => [key, kind]))
  if (!attached.every(({ key, type }) => kinds.get(key) === type)) return json(400, MISSING_MEDIA, cors)

  const { id, payload, recipientIds } = send
  if ((await recipientsSentSince(env.DB, user.id, now - DAY_MS)) + recipientIds.length > DAILY_RECIPIENTS) {
    // The count may hold this very send, committed since the lookup above by the request this one retries.
    return (await findFeedSender(env.DB, id)) === user.id ? sent() : json(429, SEND_LIMIT, cors)
  }
  try {
    await sendRecipe(env.DB, { id, senderId: user.id, title: send.recipe.title, payload, recipientIds, mediaKeys: keys }, now)
  } catch (e) {
    // The same send arriving twice at once: the other request's batch won.
    if ((await findFeedSender(env.DB, id)) !== user.id) throw e
  }
  return sent()
}

/** A step as the open answers it. */
type OpenedStep = Omit<SentRecipe['steps'][number], 'media'> & { media?: { type: MediaKind; url: string | null } }

/** GET /api/inbox: a card for each recipe waiting to be watched. No steps: those come only with the one open. */
async function inbox(req: Request, env: Env, now: number, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const rows = await listInbox(env.DB, user.id)
  return json(200, { cards: rows.map(({ id, title, sentAt, ...sender }) => ({ id, title, from: shownSender(sender), sentAt })) }, cors)
}

/**
 * POST /api/recipes/:id/open: the recipe, once. It is deleted as it is read, and each step file gets a URL
 * that carries a grant for this viewer. A step whose file has no grant keeps its media with url null, so the
 * app can say the file can't be shown.
 */
async function openSent(req: Request, env: Env, now: number, id: string, cors: Cors): Promise<Response> {
  const user = await readSession(env.DB, req.headers.get('Cookie'), now)
  if (!user) return json(401, SIGNED_OUT, cors)
  const opened = await openRecipe(env.DB, { id, recipientId: user.id, now })
  if (!opened) return json(404, GONE, cors)
  const stored = JSON.parse(opened.payload) as SentRecipe
  const steps = stored.steps.map(({ media, ...step }): OpenedStep => {
    if (!media) return step
    const token = opened.tokens.get(mediaObjectKey(opened.from.id, media.key))
    return { ...step, media: { type: media.type, url: token ? `/api/media/${media.key}?g=${token}` : null } }
  })
  return json(200, { recipe: { ...stored, title: opened.title, from: shownSender(opened), steps } }, cors)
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

/** A recipe's sender, who may no longer be a friend. */
function shownSender({ from, friend }: Sender): ReturnType<typeof publicUser> {
  return friend ? publicUser(from) : notFriend(from)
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
