import { workerUrl } from '../worker-client.ts'

const TIMEOUT_MS = 12_000

export type Me = {
  id: string
  name: string
  faceKey: string | null
  onboarded: boolean
  friendsCount: number
  /** Friend requests waiting for this person's answer. */
  requestCount: number
}

/** All the app is told about another person. */
export type Person = { id: string; name: string; faceKey: string | null }
/** One of the person's own open invites. Times are epoch milliseconds. */
export type Invite = { code: string; name: string; createdAt: number; expiresAt: number }
/** `requests` wait for this person's answer; `sent` are this person's own requests, waiting for the other. */
export type FriendsList = { friends: Person[]; requests: Person[]; sent: Person[]; invites: Invite[] }
/** What opening someone's invite link while signed in did. */
export type InviteUse =
  | { result: 'requested'; to: Person }
  | { result: 'already'; status: 'accepted' | 'pending'; to: Person }
  | { result: 'own' }
/** A share in the feed: its title and how many friends got it, never the recipe. */
export type FeedItem = { id: string; sender: Person; title: string; recipientCount: number; createdAt: number }
/** `next` goes back verbatim as `before` for the following page, or is null at the end. */
export type FeedPage = { items: FeedItem[]; next: string | null }

type ErrorCode =
  | 'invite_needed'
  | 'invite_expired'
  | 'too_many_invites'
  | 'not_found'
  | 'bad_token'
  | 'unavailable'
  | 'signed_out'
  | 'bad_name'
  | 'too_large'
  | 'bad_image'
  | 'network'
  | 'server'

const SERVER = 'Something went wrong on our side. Try again.'
const MESSAGES: Record<ErrorCode, string> = {
  invite_needed: 'You need an invite from a friend to join.',
  invite_expired: 'This invite has expired. Ask your friend for a new link.',
  too_many_invites: 'You have 20 open invites. Cancel one to make another.',
  // The Friends page shows its own sentence for this; anywhere else it is a plain server error.
  not_found: SERVER,
  bad_token: "That sign-in didn't work. Try again.",
  unavailable: 'Sign-in is unavailable right now. Try again in a minute.',
  // Never shown: getMe turns this into null.
  signed_out: SERVER,
  bad_name: 'Use 1 to 40 characters.',
  too_large: 'That photo is too big. Try another one.',
  bad_image: "That file isn't a photo we can use. Try a JPEG or PNG photo.",
  network: "Can't reach Breakfast Equation. Check your connection and try again.",
  server: SERVER,
}

/** An error whose message is the plain sentence to show the person. */
export class ApiError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode) {
    super(MESSAGES[code])
    this.code = code
  }
}

/** The sentence to show for anything a call threw. */
export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : SERVER)

type Method = 'GET' | 'POST' | 'DELETE'

/** The parsed reply, or undefined for a 204. A body is sent as JSON. */
function call(method: Method, path: string, body?: unknown): Promise<unknown> {
  return send(method, path, body === undefined ? undefined : { type: 'application/json', data: JSON.stringify(body) })
}

async function send(method: Method, path: string, payload?: { type: string; data: BodyInit }): Promise<unknown> {
  const base = workerUrl()
  if (!base) throw new ApiError('unavailable')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      credentials: 'include',
      headers: payload && { 'Content-Type': payload.type },
      body: payload?.data,
      signal: controller.signal,
    }).catch(() => {
      throw new ApiError('network')
    })
    if (res.status === 204) return undefined
    const data: unknown = await res.json().catch(() => {
      // The timer can also fire while the body is still arriving.
      throw new ApiError(controller.signal.aborted ? 'network' : 'server')
    })
    if (res.ok) return data
    const code = (data as { error?: unknown } | null)?.error
    throw new ApiError(typeof code === 'string' && Object.hasOwn(MESSAGES, code) ? (code as ErrorCode) : 'server')
  } finally {
    clearTimeout(timer)
  }
}

function userOf(reply: unknown): Me {
  const user = (reply as { user?: Me } | null | undefined)?.user
  if (!user) throw new ApiError('server')
  return user
}

async function callForUser(method: Method, path: string, body?: unknown): Promise<Me> {
  return userOf(await call(method, path, body))
}

export async function getMe(): Promise<Me | null> {
  try {
    return await callForUser('GET', '/api/me')
  } catch (e) {
    if (e instanceof ApiError && e.code === 'signed_out') return null
    throw e
  }
}

export function signInWithGoogle(credential: string, invite?: string): Promise<Me> {
  return callForUser('POST', '/api/session', { credential, invite })
}

/** Only answered by a local Worker with DEV_AUTH on. */
export function devSignIn(email: string, name: string, invite?: string): Promise<Me> {
  return callForUser('POST', '/api/dev-session', { email, name, invite })
}

export async function signOut(): Promise<void> {
  await call('DELETE', '/api/session')
}

export function setName(name: string): Promise<Me> {
  return callForUser('POST', '/api/me/name', { name })
}

/** Saves the name and marks onboarding done. */
export function finishOnboarding(name: string): Promise<Me> {
  return callForUser('POST', '/api/me/onboarded', { name })
}

/** Sends the image as the raw body, typed as the Blob is (image/webp or image/png). */
export async function uploadFace(blob: Blob): Promise<Me> {
  return userOf(await send('POST', '/api/me/face', { type: blob.type, data: blob }))
}

export function removeFace(): Promise<Me> {
  return callForUser('DELETE', '/api/me/face')
}

/** The face image, served only to its owner and accepted friends. The version busts the cache. */
export function faceUrl(userId: string, faceKey: string): string {
  return `${workerUrl() ?? ''}/api/faces/${encodeURIComponent(userId)}?v=${encodeURIComponent(faceKey)}`
}

export async function getFriends(): Promise<FriendsList> {
  const list = (await call('GET', '/api/friends')) as Partial<FriendsList> | null | undefined
  if (!list?.friends || !list.requests || !list.sent || !list.invites) throw new ApiError('server')
  return list as FriendsList
}

/** A single-use link for the named person, open for 14 days. */
export async function createInvite(name: string): Promise<Invite> {
  const invite = ((await call('POST', '/api/invites', { name })) as { invite?: Invite } | null | undefined)?.invite
  if (!invite) throw new ApiError('server')
  return invite
}

/** Opens someone's invite link while signed in: a friend request to its owner, unless the pair is already connected. */
export async function openInvite(code: string): Promise<InviteUse> {
  const reply = (await call('POST', `/api/invites/${encodeURIComponent(code)}/use`)) as Partial<Record<string, unknown>> | null | undefined
  const to = reply?.to as Partial<Person> | undefined
  const named = typeof to?.id === 'string' && typeof to.name === 'string'
  if (reply?.result === 'own') return { result: 'own' }
  if (reply?.result === 'requested' && named) return reply as InviteUse
  if (reply?.result === 'already' && named && (reply.status === 'accepted' || reply.status === 'pending')) return reply as InviteUse
  throw new ApiError('server')
}

export async function cancelInvite(code: string): Promise<void> {
  await call('DELETE', `/api/invites/${encodeURIComponent(code)}`)
}

export async function acceptFriend(id: string): Promise<Person> {
  const friend = ((await call('POST', `/api/friends/${encodeURIComponent(id)}/accept`)) as { friend?: Person } | null | undefined)?.friend
  if (!friend) throw new ApiError('server')
  return friend
}

/** Declines a request or removes a friend. */
export async function removeFriend(id: string): Promise<void> {
  await call('DELETE', `/api/friends/${encodeURIComponent(id)}`)
}

const FEED_PAGE = 30

function isFeedItem(x: unknown): x is FeedItem {
  const i = x as Partial<FeedItem> | null
  return (
    typeof i?.id === 'string' &&
    typeof i.title === 'string' &&
    typeof i.recipientCount === 'number' &&
    typeof i.createdAt === 'number' &&
    typeof i.sender?.id === 'string' &&
    typeof i.sender.name === 'string'
  )
}

/** The newest 30 shares, or the 30 after a cursor from an earlier page. */
export async function getFeed(before?: string): Promise<FeedPage> {
  const query = new URLSearchParams({ limit: String(FEED_PAGE) })
  if (before !== undefined) query.set('before', before)
  const reply = (await call('GET', `/api/feed?${query}`)) as Partial<FeedPage> | null | undefined
  const next = reply?.next
  if (!Array.isArray(reply?.items) || !reply.items.every(isFeedItem) || (next !== null && typeof next !== 'string')) {
    throw new ApiError('server')
  }
  return { items: reply.items, next }
}

/** The full address of an invite on this site, to send to the friend. */
export function inviteLink(code: string): string {
  return new URL(`${import.meta.env.BASE_URL}invite/${code}`, window.location.origin).href
}
