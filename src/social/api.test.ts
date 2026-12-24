import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  devSignIn,
  faceUrl,
  finishOnboarding,
  getFeed,
  getFriends,
  getMe,
  openInvite,
  removeFace,
  setName,
  signInWithGoogle,
  signOut,
  uploadFace,
} from './api.ts'

const USER = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 0, requestCount: 0 }
const INVITE_NEEDED = 'You need an invite from a friend to join.'
const BAD_TOKEN = "That sign-in didn't work. Try again."
const UNAVAILABLE = 'Sign-in is unavailable right now. Try again in a minute.'
const NETWORK = "Can't reach Breakfast Equation. Check your connection and try again."
const SERVER = 'Something went wrong on our side. Try again.'

let fetchMock: ReturnType<typeof vi.fn>

const sent = () => fetchMock.mock.calls[0] as [string, RequestInit]
const reply = (status: number, body: unknown) => fetchMock.mockImplementation(async () => Response.json(body, { status }))

beforeEach(() => {
  vi.stubEnv('VITE_WORKER_URL', 'https://worker.example/')
  fetchMock = vi.fn(async () => Response.json({ user: USER }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('getMe', () => {
  it('asks /api/me with the session cookie and returns the user', async () => {
    expect(await getMe()).toEqual(USER)
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/me')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('include')
  })

  it('is null when signed out', async () => {
    reply(401, { error: 'signed_out' })
    expect(await getMe()).toBeNull()
  })

  it('throws network when fetch fails', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(getMe()).rejects.toMatchObject({ code: 'network', message: NETWORK })
    await expect(getMe()).rejects.toBeInstanceOf(ApiError)
  })

  it('gives up after 12 seconds as a network failure', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    )
    const result = getMe().catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(12_000)
    expect(await result).toMatchObject({ code: 'network' })
  })

  it('also times out when the body stalls after the headers', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => ({
      ok: true,
      status: 200,
      json: () => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    }))
    const result = getMe().catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(12_000)
    expect(await result).toMatchObject({ code: 'network' })
  })

  it('refuses without a Worker address, without calling fetch', async () => {
    vi.stubEnv('VITE_WORKER_URL', '')
    await expect(getMe()).rejects.toMatchObject({ code: 'unavailable', message: UNAVAILABLE })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('signing in and out', () => {
  it('posts the Google credential and invite', async () => {
    expect(await signInWithGoogle('cred', 'code1')).toEqual(USER)
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/session')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body as string)).toEqual({ credential: 'cred', invite: 'code1' })
  })

  it.each([
    [403, 'invite_needed', INVITE_NEEDED],
    [401, 'bad_token', BAD_TOKEN],
    [503, 'unavailable', UNAVAILABLE],
    [500, 'server', SERVER],
  ])('maps a %i %s to its code and sentence', async (status, code, message) => {
    reply(status, { error: code })
    await expect(signInWithGoogle('cred')).rejects.toMatchObject({ code, message })
  })

  it.each([
    ['a 500 that is not JSON', () => new Response('<html>oops</html>', { status: 500 })],
    ['an unknown error name', () => Response.json({ error: 'bad_request' }, { status: 400 })],
    ['a 200 that is not JSON', () => new Response('<html></html>')],
    ['a 200 without a user', () => Response.json({})],
  ])('calls %s a server error', async (_what, response) => {
    fetchMock.mockImplementation(async () => response())
    await expect(signInWithGoogle('cred')).rejects.toMatchObject({ code: 'server', message: SERVER })
  })

  it('posts the dev sign-in', async () => {
    expect(await devSignIn('maya@example.com', 'Maya')).toEqual(USER)
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/dev-session')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(init.body as string)).toEqual({ email: 'maya@example.com', name: 'Maya' })
  })

  it('deletes the session and ignores the empty 204', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
    await expect(signOut()).resolves.toBeUndefined()
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/session')
    expect(init.method).toBe('DELETE')
    expect(init.credentials).toBe('include')
  })

  it('throws when the sign-out is refused', async () => {
    reply(500, { error: 'server' })
    await expect(signOut()).rejects.toMatchObject({ code: 'server' })
  })
})

describe('profile and face', () => {
  it.each([
    ['setName', setName, '/api/me/name'],
    ['finishOnboarding', finishOnboarding, '/api/me/onboarded'],
  ] as const)('%s posts the name and returns the user', async (_what, send, path) => {
    expect(await send('Maya')).toEqual(USER)
    const [url, init] = sent()
    expect(url).toBe(`https://worker.example${path}`)
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(init.body as string)).toEqual({ name: 'Maya' })
  })

  it('keeps the not_found code but shows the generic sentence, so only the Friends page words it', async () => {
    reply(404, { error: 'not_found' })
    await expect(setName('Maya')).rejects.toMatchObject({ code: 'not_found', message: SERVER })
  })

  it('maps bad_name to its sentence', async () => {
    reply(400, { error: 'bad_name' })
    await expect(setName('')).rejects.toMatchObject({ code: 'bad_name', message: 'Use 1 to 40 characters.' })
  })

  it('uploads the image as the raw body with its own type', async () => {
    const blob = new Blob(['RIFF'], { type: 'image/webp' })
    expect(await uploadFace(blob)).toEqual(USER)
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/me/face')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.headers).toEqual({ 'Content-Type': 'image/webp' })
    expect(init.body).toBe(blob)
  })

  it.each([
    [413, 'too_large', 'That photo is too big. Try another one.'],
    [415, 'bad_image', "That file isn't a photo we can use. Try a JPEG or PNG photo."],
  ])('maps a %i %s to its sentence', async (status, code, message) => {
    reply(status, { error: code })
    await expect(uploadFace(new Blob(['x'], { type: 'image/png' }))).rejects.toMatchObject({ code, message })
  })

  it('removes the face', async () => {
    expect(await removeFace()).toEqual(USER)
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/me/face')
    expect(init.method).toBe('DELETE')
    expect(init.credentials).toBe('include')
  })

  it('builds the face address with the version', () => {
    expect(faceUrl('u 1', 'k/2')).toBe('https://worker.example/api/faces/u%201?v=k%2F2')
  })
})

describe('feed', () => {
  const ITEM = { id: 'i1', sender: { id: 'u2', name: 'Ari', faceKey: null }, title: 'Oats', recipientCount: 2, createdAt: 5 }

  it('asks for the newest 30 with the session cookie', async () => {
    reply(200, { items: [ITEM], next: '5.i1' })
    expect(await getFeed()).toEqual({ items: [ITEM], next: '5.i1' })
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/feed?limit=30')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('include')
  })

  it('passes the cursor back as before', async () => {
    reply(200, { items: [], next: null })
    expect(await getFeed('5.i1')).toEqual({ items: [], next: null })
    expect(sent()[0]).toBe('https://worker.example/api/feed?limit=30&before=5.i1')
  })

  it.each([[{ next: null }], [{ items: [], next: 5 }], [{ items: [{ ...ITEM, title: 3 }], next: null }], [null]])(
    'refuses a reply of the wrong shape: %j',
    async (body) => {
      reply(200, body)
      await expect(getFeed()).rejects.toMatchObject({ code: 'server' })
    },
  )
})

describe('friends', () => {
  const AVA = { id: 'u2', name: 'Ava', faceKey: null }

  it('returns friends, requests, sent requests and invites', async () => {
    const list = { friends: [], requests: [], sent: [AVA], invites: [] }
    reply(200, list)
    expect(await getFriends()).toEqual(list)
  })

  it('refuses a list without sent requests', async () => {
    reply(200, { friends: [], requests: [], invites: [] })
    await expect(getFriends()).rejects.toMatchObject({ code: 'server' })
  })
})

describe('openInvite', () => {
  const AVA = { id: 'u2', name: 'Ava', faceKey: null }

  it.each([
    [{ result: 'requested', to: AVA }],
    [{ result: 'already', status: 'accepted', to: AVA }],
    [{ result: 'already', status: 'pending', to: AVA }],
    [{ result: 'own' }],
  ])('posts to the code and returns %j', async (body) => {
    reply(200, body)
    expect(await openInvite('a/b')).toEqual(body)
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/invites/a%2Fb/use')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
  })

  it.each([
    [{ result: 'requested' }],
    [{ result: 'already', to: AVA }],
    [{ result: 'already', status: 'maybe', to: AVA }],
    [{ result: 'nope' }],
    [null],
  ])('refuses a reply of the wrong shape: %j', async (body) => {
    reply(200, body)
    await expect(openInvite('abc')).rejects.toMatchObject({ code: 'server' })
  })

  it.each([
    [403, 'invite_expired'],
    [403, 'invite_needed'],
  ])('throws %i %s', async (status, code) => {
    reply(status, { error: code })
    await expect(openInvite('abc')).rejects.toMatchObject({ code })
  })
})
