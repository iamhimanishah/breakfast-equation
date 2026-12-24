import { workerUrl } from '../worker-client.ts'

const TIMEOUT_MS = 12_000

export type Me = { id: string; name: string; faceKey: string | null; onboarded: boolean; friendsCount: number }

type ErrorCode =
  | 'invite_needed'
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
