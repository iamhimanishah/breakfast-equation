import { workerUrl } from '../worker-client.ts'
import { STEP_ACTIONS, type DraftStep } from './send/breakdown.ts'

const TIMEOUT_MS = 12_000
/** Longer than the Worker's own 10 s wait for the AI. */
const BREAKDOWN_TIMEOUT_MS = 20_000
const SEND_TIMEOUT_MS = 30_000
/** An upload has no overall limit (25 MB can take minutes), only this one on standing still. */
const UPLOAD_STALL_MS = 30_000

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
/** An uploaded step photo or video. */
export type Media = { key: string; type: 'image' | 'video' }
/** A recipe as sent. `id` is made by the page, so that a retry of the same send doesn't send twice. */
export type SendInput = {
  id: string
  title: string
  ingredients: { name: string; qty: string; unit: string }[]
  steps: (DraftStep & { media?: Media })[]
  servings?: number
  recipientIds: string[]
}

/** A recipe waiting in the inbox. Every card is unread: opening one deletes it. `sentAt` is epoch milliseconds. */
export type InboxCard = { id: string; title: string; from: Person; sentAt: number }
/** A step as opened. `url` is a full address, or null when the file can't be shown. */
export type OpenedStep = DraftStep & { media?: { url: string | null; type: 'image' | 'video' } }
/** A recipe as opened, once. */
export type OpenedRecipe = {
  title: string
  from: Person
  steps: OpenedStep[]
  ingredients: { name: string; qty: string; unit: string }[]
  servings?: number
}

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
  | 'ai_limit'
  | 'busy'
  | 'paused'
  | 'ai_failed'
  | 'ai_unreadable'
  | 'upstream'
  | 'bad_media'
  | 'bad_recipients'
  | 'bad_recipe'
  | 'upload_limit'
  | 'send_limit'
  | 'gone'
  | 'network'
  | 'server'

const SERVER = 'Something went wrong on our side. Try again.'
const AI_FAILED = "The AI couldn't help this time. Your steps are still here to edit."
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
  too_large: 'That file is too big. Try another one.',
  bad_image: "That file isn't a photo we can use. Try a JPEG or PNG photo.",
  ai_limit: "You've used today's AI breakdowns. Your steps are still here to edit.",
  busy: 'The AI is busy right now. Try again later.',
  // The Worker's sentence is for the recipe tool, where people pick a food by hand.
  paused: 'AI help is paused until tomorrow. Your steps are still here to edit.',
  ai_failed: AI_FAILED,
  ai_unreadable: AI_FAILED,
  upstream: AI_FAILED,
  bad_media: "That file isn't a photo or video we can use.",
  bad_recipients: "Someone you picked isn't a friend anymore. Check the list and try again.",
  bad_recipe: "Something in the recipe isn't right. Check it and try again.",
  upload_limit: "You've uploaded 200 MB today. Try again tomorrow.",
  send_limit: "You've sent 100 recipes today. Try again tomorrow.",
  gone: 'This recipe was already watched.',
  network: "Can't reach Breakfast Equation. Check your connection and try again.",
  server: SERVER,
}

/** The codes whose sentence is the Worker's own, when it sends one. No other server text reaches the page. */
const SERVER_WORDED: readonly ErrorCode[] = ['ai_limit', 'busy', 'bad_recipe', 'bad_media']

/** An error whose message is the plain sentence to show the person. */
export class PlainError extends Error {}

export class ApiError extends PlainError {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message?: string) {
    super(message || MESSAGES[code])
    this.code = code
  }
}

/** The sentence to show for anything a call threw. */
export const messageOf = (e: unknown) => (e instanceof PlainError ? e.message : SERVER)

/** The error a refused request's body stands for. */
function errorOf(data: unknown): ApiError {
  const body = data as { error?: unknown; message?: unknown } | null | undefined
  const name = body?.error
  const code = typeof name === 'string' && Object.hasOwn(MESSAGES, name) ? (name as ErrorCode) : 'server'
  const worded = SERVER_WORDED.includes(code) && typeof body?.message === 'string'
  return new ApiError(code, worded ? (body.message as string) : undefined)
}

type Method = 'GET' | 'POST' | 'DELETE'

/** The parsed reply, or undefined for a 204. A body is sent as JSON. */
function call(method: Method, path: string, body?: unknown, timeoutMs?: number): Promise<unknown> {
  return send(method, path, body === undefined ? undefined : { type: 'application/json', data: JSON.stringify(body) }, timeoutMs)
}

async function send(method: Method, path: string, payload?: { type: string; data: BodyInit }, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  const base = workerUrl()
  if (!base) throw new ApiError('unavailable')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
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
    throw errorOf(data)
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

function isDraftStep(x: unknown): x is DraftStep {
  const s = x as Partial<DraftStep> | null
  return typeof s?.text === 'string' && s.text.trim() !== '' && STEP_ACTIONS.some((action) => action === s.action)
}

/** The AI's steps for a recipe's text. */
export async function breakdownWithAi({ title, text }: { title: string; text: string }): Promise<DraftStep[]> {
  const reply = await call('POST', '/api/breakdown', { title, text }, BREAKDOWN_TIMEOUT_MS)
  const steps = (reply as { steps?: unknown } | null | undefined)?.steps
  if (!Array.isArray(steps) || steps.length === 0 || !steps.every(isDraftStep)) throw new ApiError('ai_unreadable')
  return steps
}

function mediaOf(reply: unknown): Media {
  const media = (reply as { media?: Partial<Media> } | null | undefined)?.media
  if (typeof media?.key !== 'string' || !media.key || (media.type !== 'image' && media.type !== 'video')) throw new ApiError('server')
  return { key: media.key, type: media.type }
}

/**
 * Sends a step's photo or video as the raw body. XMLHttpRequest, because fetch reports no upload progress.
 * `onProgress` gets 0 to 1. Aborting `signal` rejects with its reason, so a cancel is not taken for a failure.
 */
export function uploadMedia(blob: Blob, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<Media> {
  return new Promise((resolve, reject) => {
    const base = workerUrl()
    if (!base) throw new ApiError('unavailable')
    signal?.throwIfAborted()
    const xhr = new XMLHttpRequest()
    let stall: ReturnType<typeof setTimeout>
    const settle = () => {
      clearTimeout(stall)
      signal?.removeEventListener('abort', cancel)
    }
    const stop = (reason: unknown) => {
      settle()
      reject(reason)
      xhr.abort()
    }
    const cancel = () => stop(signal?.reason)
    const watch = () => {
      clearTimeout(stall)
      stall = setTimeout(() => stop(new ApiError('network')), UPLOAD_STALL_MS)
    }

    xhr.open('POST', `${base}/api/media`)
    xhr.withCredentials = true
    xhr.setRequestHeader('Content-Type', blob.type)
    xhr.upload.onprogress = (e) => {
      watch()
      if (e.lengthComputable) onProgress?.(e.loaded / e.total)
    }
    xhr.onerror = () => {
      settle()
      reject(new ApiError('network'))
    }
    xhr.onload = () => {
      settle()
      try {
        const data: unknown = JSON.parse(xhr.responseText)
        if (xhr.status < 200 || xhr.status >= 300) throw errorOf(data)
        resolve(mediaOf(data))
      } catch (e) {
        // Anything else thrown here is a body that is not JSON.
        reject(e instanceof ApiError ? e : new ApiError('server'))
      }
    }
    signal?.addEventListener('abort', cancel)
    watch()
    xhr.send(blob)
  })
}

/** Deletes an upload that hasn't been sent. */
export async function removeMedia(key: string): Promise<void> {
  await call('DELETE', `/api/media/${encodeURIComponent(key)}`)
}

function isPerson(x: unknown): x is Person {
  const p = x as Partial<Person> | null
  return typeof p?.id === 'string' && typeof p.name === 'string'
}

/** Sends the recipe to the chosen friends and returns them. */
export async function sendRecipe(input: SendInput): Promise<Person[]> {
  const sentTo = ((await call('POST', '/api/recipes', input, SEND_TIMEOUT_MS)) as { sentTo?: unknown } | null | undefined)?.sentTo
  if (!Array.isArray(sentTo) || !sentTo.every(isPerson)) throw new ApiError('server')
  return sentTo
}

/** The full address of an invite on this site, to send to the friend. */
export function inviteLink(code: string): string {
  return new URL(`${import.meta.env.BASE_URL}invite/${code}`, window.location.origin).href
}

function isInboxCard(x: unknown): x is InboxCard {
  const c = x as Partial<InboxCard> | null
  return typeof c?.id === 'string' && typeof c.title === 'string' && typeof c.sentAt === 'number' && isPerson(c.from)
}

/** The recipes waiting for this person, newest first. */
export async function getInbox(): Promise<InboxCard[]> {
  const cards = ((await call('GET', '/api/inbox')) as { cards?: unknown } | null | undefined)?.cards
  if (!Array.isArray(cards) || !cards.every(isInboxCard)) throw new ApiError('server')
  return cards
}

function isOpenedStep(x: unknown): x is OpenedStep {
  const media = (x as { media?: Partial<NonNullable<OpenedStep['media']>> } | null)?.media
  if (!isDraftStep(x)) return false
  return media === undefined || ((media.url === null || typeof media.url === 'string') && (media.type === 'image' || media.type === 'video'))
}

function isOpenedRecipe(x: unknown): x is OpenedRecipe {
  const r = x as Partial<OpenedRecipe> | null
  return typeof r?.title === 'string' && isPerson(r.from) && Array.isArray(r.steps) && r.steps.every(isOpenedStep) && Array.isArray(r.ingredients)
}

/** Opens a recipe from the inbox, which deletes it: a second open is a 404 `gone`. Media urls get the Worker's origin. */
export async function openRecipe(id: string): Promise<OpenedRecipe> {
  const recipe = ((await call('POST', `/api/recipes/${encodeURIComponent(id)}/open`)) as { recipe?: unknown } | null | undefined)?.recipe
  if (!isOpenedRecipe(recipe)) throw new ApiError('server')
  const base = workerUrl() ?? ''
  return {
    ...recipe,
    steps: recipe.steps.map((step) => (step.media?.url ? { ...step, media: { ...step.media, url: `${base}${step.media.url}` } } : step)),
  }
}
