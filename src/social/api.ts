import { workerUrl } from '../worker-client.ts'

const TIMEOUT_MS = 12_000

export type Me = { id: string; name: string; faceKey: string | null }

type ErrorCode = 'invite_needed' | 'bad_token' | 'unavailable' | 'signed_out' | 'network' | 'server'

const SERVER = 'Something went wrong on our side. Try again.'
const MESSAGES: Record<ErrorCode, string> = {
  invite_needed: 'You need an invite from a friend to join.',
  bad_token: "That sign-in didn't work. Try again.",
  unavailable: 'Sign-in is unavailable right now. Try again in a minute.',
  // Never shown: getMe turns this into null.
  signed_out: SERVER,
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

/** The parsed reply, or undefined for a 204. */
async function call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<unknown> {
  const base = workerUrl()
  if (!base) throw new ApiError('unavailable')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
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

async function callForUser(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Me> {
  const user = ((await call(method, path, body)) as { user?: Me } | null | undefined)?.user
  if (!user) throw new ApiError('server')
  return user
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
