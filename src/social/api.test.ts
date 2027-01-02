import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAUSED } from '../../worker/src/messages.ts'
import {
  ApiError,
  breakdownWithAi,
  devSignIn,
  faceUrl,
  finishOnboarding,
  getFeed,
  getFriends,
  getInbox,
  getMe,
  messageOf,
  openInvite,
  openRecipe,
  PlainError,
  removeFace,
  removeMedia,
  sendRecipe,
  setName,
  signInWithGoogle,
  signOut,
  uploadFace,
  uploadMedia,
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
    [413, 'too_large', 'That file is too big. Try another one.'],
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

/** A request that never answers, and fails when its signal aborts. */
const hang = () =>
  fetchMock.mockImplementation(
    (_url: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
  )

const AI_FAILED = "The AI couldn't help this time. Your steps are still here to edit."
const BUSY = 'The AI is busy right now. Try again later.'
const AI_PAUSED = 'AI help is paused until tomorrow. Your steps are still here to edit.'
const BAD_MEDIA = "That file isn't a photo or video we can use."

describe('messageOf', () => {
  it('shows the sentence of any PlainError, and the generic one for anything else', () => {
    expect(messageOf(new PlainError('Videos can be up to 30 seconds.'))).toBe('Videos can be up to 30 seconds.')
    expect(messageOf(new ApiError('network'))).toBe(NETWORK)
    expect(messageOf(new TypeError('x is undefined'))).toBe(SERVER)
  })
})

describe('breakdownWithAi', () => {
  const STEPS = [
    { text: 'Toast the bread.', action: 'toast' },
    { text: 'Serve.', action: 'serve' },
  ]
  const ask = () => breakdownWithAi({ title: 'Toast', text: 'Toast the bread. Serve.' })

  it('posts the title and text and returns the steps', async () => {
    reply(200, { steps: STEPS })
    expect(await ask()).toEqual(STEPS)
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/breakdown')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(init.body as string)).toEqual({ title: 'Toast', text: 'Toast the bread. Serve.' })
  })

  it.each([
    [null],
    [{}],
    [{ steps: [] }],
    [{ steps: [null] }],
    [{ steps: [{ text: '  ', action: 'toast' }] }],
    [{ steps: [{ text: 'Wave.', action: 'wave' }] }],
    [{ steps: [{ action: 'toast' }] }],
  ])('calls a reply of the wrong shape unreadable: %j', async (body) => {
    reply(200, body)
    await expect(ask()).rejects.toMatchObject({ code: 'ai_unreadable', message: AI_FAILED })
  })

  it('waits 20 seconds before giving up', async () => {
    vi.useFakeTimers()
    hang()
    let failure: unknown
    void ask().catch((e: unknown) => (failure = e))
    await vi.advanceTimersByTimeAsync(19_999)
    expect(failure).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(failure).toMatchObject({ code: 'network' })
  })

  it.each([
    [429, 'ai_limit', "You've used today's AI breakdowns. Your steps are still here to edit."],
    [429, 'busy', BUSY],
    [429, 'paused', AI_PAUSED],
    [502, 'ai_failed', AI_FAILED],
    [502, 'ai_unreadable', AI_FAILED],
    [502, 'upstream', AI_FAILED],
  ])('maps a %i %s without a server message to its sentence', async (status, code, message) => {
    reply(status, { error: code, message: '' })
    await expect(ask()).rejects.toMatchObject({ code, message })
  })

  it.each(['ai_limit', 'busy', 'bad_recipe', 'bad_media'])('shows the server message for %s', async (code) => {
    reply(429, { error: code, message: 'Words from the Worker.' })
    await expect(ask()).rejects.toMatchObject({ code, message: 'Words from the Worker.' })
  })

  it('says in its own words that AI help is paused', async () => {
    reply(429, { error: 'paused', message: PAUSED.ai })
    await expect(ask()).rejects.toMatchObject({ code: 'paused', message: AI_PAUSED })
  })

  it.each([
    ['ai_failed', AI_FAILED],
    ['server', SERVER],
    ['constructor', SERVER],
  ])('never shows the server message for %s', async (code, message) => {
    reply(502, { error: code, message: 'internal detail' })
    await expect(ask()).rejects.toMatchObject({ message })
  })
})

describe('sendRecipe', () => {
  const AVA = { id: 'u2', name: 'Ava', faceKey: null }
  const INPUT = {
    id: '3f2b8c1a-0000-4000-8000-000000000000',
    title: 'Toast',
    ingredients: [{ name: 'Bread', qty: '1', unit: '' }],
    steps: [{ text: 'Toast the bread.', action: 'toast' as const, media: { key: 'm1', type: 'image' as const } }],
    servings: 2,
    recipientIds: ['u2'],
  }

  it('posts the recipe and returns who it went to', async () => {
    reply(201, { sentTo: [AVA] })
    expect(await sendRecipe(INPUT)).toEqual([AVA])
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/recipes')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(init.body as string)).toEqual(INPUT)
  })

  it.each([[null], [{}], [{ sentTo: 'u2' }], [{ sentTo: [{ id: 'u2' }] }], [{ sentTo: [null] }]])(
    'refuses a reply of the wrong shape: %j',
    async (body) => {
      reply(201, body)
      await expect(sendRecipe(INPUT)).rejects.toMatchObject({ code: 'server' })
    },
  )

  it('waits 30 seconds before giving up', async () => {
    vi.useFakeTimers()
    hang()
    let failure: unknown
    void sendRecipe(INPUT).catch((e: unknown) => (failure = e))
    await vi.advanceTimersByTimeAsync(29_999)
    expect(failure).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(failure).toMatchObject({ code: 'network' })
  })

  it.each([
    ['bad_recipe', "Something in the recipe isn't right. Check it and try again."],
    ['bad_recipients', "Someone you picked isn't a friend anymore. Check the list and try again."],
    ['bad_media', BAD_MEDIA],
  ])('maps %s to its sentence', async (code, message) => {
    reply(400, { error: code })
    await expect(sendRecipe(INPUT)).rejects.toMatchObject({ code, message })
  })

  it('gives a 429 send_limit its own sentence', async () => {
    reply(429, { error: 'send_limit' })
    await expect(sendRecipe(INPUT)).rejects.toMatchObject({ code: 'send_limit', message: "You've sent 100 recipes today. Try again tomorrow." })
  })
})

describe('getInbox', () => {
  const CARD = { id: 'r1', title: 'Toast', from: { id: 'u2', name: 'Ava', faceKey: null }, sentAt: 1_700_000_000_000 }

  it('asks /api/inbox with the session cookie and returns the cards', async () => {
    reply(200, { cards: [CARD] })
    expect(await getInbox()).toEqual([CARD])
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/inbox')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('include')
  })

  it.each([[null], [{}], [{ cards: 'r1' }], [{ cards: [{ id: 'r1', title: 'Toast' }] }], [{ cards: [{ ...CARD, sentAt: 'now' }] }]])(
    'refuses a reply of the wrong shape: %j',
    async (body) => {
      reply(200, body)
      await expect(getInbox()).rejects.toMatchObject({ code: 'server' })
    },
  )

  it('keeps signed_out, so polling can stop', async () => {
    reply(401, { error: 'signed_out' })
    await expect(getInbox()).rejects.toMatchObject({ code: 'signed_out' })
  })
})

describe('openRecipe', () => {
  const FROM = { id: 'u2', name: 'Ava', faceKey: 'f1' }
  const recipe = (steps: unknown[]) => ({
    title: 'Toast',
    from: FROM,
    steps,
    ingredients: [{ name: 'Bread', qty: '1', unit: '' }],
    servings: 2,
  })

  it('posts the open and puts the Worker in front of each media url, keeping null', async () => {
    reply(200, {
      recipe: recipe([
        { text: 'Toast the bread.', action: 'toast', media: { url: '/api/media/m1?g=t1', type: 'image' } },
        { text: 'Spread it.', action: 'spread', media: { url: null, type: 'video' } },
        { text: 'Serve.', action: 'serve' },
      ]),
    })
    const opened = await openRecipe('r 1')
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/recipes/r%201/open')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(opened).toEqual(
      recipe([
        { text: 'Toast the bread.', action: 'toast', media: { url: 'https://worker.example/api/media/m1?g=t1', type: 'image' } },
        { text: 'Spread it.', action: 'spread', media: { url: null, type: 'video' } },
        { text: 'Serve.', action: 'serve' },
      ]),
    )
  })

  it('gives a 404 gone its own sentence', async () => {
    reply(404, { error: 'gone', message: "This recipe was already watched or isn't yours." })
    await expect(openRecipe('r1')).rejects.toMatchObject({ code: 'gone', message: 'This recipe was already watched.' })
  })

  it.each([[null], [{}], [{ recipe: { title: 'Toast' } }], [{ recipe: { ...recipe([]), from: null } }], [{ recipe: recipe([{ text: 1 }]) }]])(
    'refuses a reply of the wrong shape: %j',
    async (body) => {
      reply(200, body)
      await expect(openRecipe('r1')).rejects.toMatchObject({ code: 'server' })
    },
  )
})

describe('removeMedia', () => {
  it('deletes the upload by its key', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
    await expect(removeMedia('a/b')).resolves.toBeUndefined()
    const [url, init] = sent()
    expect(url).toBe('https://worker.example/api/media/a%2Fb')
    expect(init.method).toBe('DELETE')
    expect(init.credentials).toBe('include')
  })
})

/** Stands in for XMLHttpRequest: a test drives its progress and answer by hand. */
class FakeXhr {
  static last: FakeXhr
  upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {}
  onload?: () => void
  onerror?: () => void
  method = ''
  url = ''
  headers: Record<string, string> = {}
  withCredentials = false
  body: unknown
  status = 0
  responseText = ''
  aborted = false

  constructor() {
    FakeXhr.last = this
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send(body: unknown) {
    this.body = body
  }
  abort() {
    this.aborted = true
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total })
  }
  answer(status: number, body: unknown) {
    this.status = status
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body)
    this.onload?.()
  }
}

describe('uploadMedia', () => {
  const BLOB = new Blob(['x'], { type: 'video/mp4' })
  const MEDIA = { key: '3f2b8c1a', type: 'video' }

  beforeEach(() => {
    FakeXhr.last = undefined as unknown as FakeXhr
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
  })

  it('posts the raw file with the session cookie and its own type, and returns the media', async () => {
    const result = uploadMedia(BLOB)
    const xhr = FakeXhr.last
    expect([xhr.method, xhr.url]).toEqual(['POST', 'https://worker.example/api/media'])
    expect(xhr.withCredentials).toBe(true)
    expect(xhr.headers).toEqual({ 'Content-Type': 'video/mp4' })
    expect(xhr.body).toBe(BLOB)
    xhr.answer(201, { media: MEDIA })
    expect(await result).toEqual(MEDIA)
  })

  it('reports progress from 0 to 1', async () => {
    const seen: number[] = []
    const result = uploadMedia(BLOB, (fraction) => seen.push(fraction))
    FakeXhr.last.progress(0, 200)
    FakeXhr.last.progress(50, 200)
    FakeXhr.last.progress(200, 200)
    FakeXhr.last.answer(201, { media: MEDIA })
    await result
    expect(seen).toEqual([0, 0.25, 1])
  })

  it.each([
    [413, { error: 'too_large' }, 'too_large', 'That file is too big. Try another one.'],
    [415, { error: 'bad_media' }, 'bad_media', BAD_MEDIA],
    [429, { error: 'upload_limit' }, 'upload_limit', "You've uploaded 200 MB today. Try again tomorrow."],
    [401, { error: 'signed_out' }, 'signed_out', SERVER],
    [500, '<html>oops</html>', 'server', SERVER],
    [201, '<html></html>', 'server', SERVER],
    [201, {}, 'server', SERVER],
    [201, { media: { key: '', type: 'video' } }, 'server', SERVER],
    [201, { media: { key: 'k', type: 'audio' } }, 'server', SERVER],
  ])('turns a %i %j into %s', async (status, body, code, message) => {
    const result = uploadMedia(BLOB)
    FakeXhr.last.answer(status, body)
    await expect(result).rejects.toMatchObject({ code, message })
  })

  it('calls a failed connection network', async () => {
    const result = uploadMedia(BLOB)
    FakeXhr.last.onerror?.()
    await expect(result).rejects.toMatchObject({ code: 'network' })
  })

  it('refuses without a Worker address, without sending', async () => {
    vi.stubEnv('VITE_WORKER_URL', '')
    await expect(uploadMedia(BLOB)).rejects.toMatchObject({ code: 'unavailable' })
    expect(FakeXhr.last).toBeUndefined()
  })

  it('gives up after 30 seconds without progress, however long the upload has run', async () => {
    vi.useFakeTimers()
    let failure: unknown
    void uploadMedia(BLOB).catch((e: unknown) => (failure = e))
    for (let i = 1; i <= 4; i++) {
      await vi.advanceTimersByTimeAsync(29_000)
      FakeXhr.last.progress(i, 10)
    }
    await vi.advanceTimersByTimeAsync(29_999)
    expect(failure).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(failure).toMatchObject({ code: 'network' })
    expect(FakeXhr.last.aborted).toBe(true)
  })

  it('gives up after 30 seconds on an upload that never starts', async () => {
    vi.useFakeTimers()
    let failure: unknown
    void uploadMedia(BLOB).catch((e: unknown) => (failure = e))
    await vi.advanceTimersByTimeAsync(29_999)
    expect(failure).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(failure).toMatchObject({ code: 'network' })
    expect(FakeXhr.last.aborted).toBe(true)
  })

  it('leaves no timer behind once it is answered', async () => {
    vi.useFakeTimers()
    const result = uploadMedia(BLOB)
    FakeXhr.last.answer(201, { media: MEDIA })
    await result
    expect(vi.getTimerCount()).toBe(0)
  })

  it("aborts the request and rejects with the signal's reason", async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const reason = new Error('cancelled by the person')
    const result = uploadMedia(BLOB, undefined, controller.signal)
    controller.abort(reason)
    await expect(result).rejects.toBe(reason)
    expect(FakeXhr.last.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not send when the signal is already aborted', async () => {
    const reason = new Error('cancelled')
    await expect(uploadMedia(BLOB, undefined, AbortSignal.abort(reason))).rejects.toBe(reason)
    expect(FakeXhr.last).toBeUndefined()
  })
})
