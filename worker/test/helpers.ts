import { expect, vi } from 'vitest'
import type { Env } from '../src/env.ts'
import { handleApi } from '../src/social/api.ts'
import { createUser, type User } from '../src/social/db.ts'
import { SESSION_COOKIE, startSession } from '../src/social/session.ts'
import { testD1 } from './d1.ts'

export const PAGES = 'https://iamhimanishah.github.io'

/** A binding that fails the test if anything touches it. */
export const untouchable = new Proxy(
  {},
  {
    get() {
      throw new Error('binding used')
    },
  },
)

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    OPENAI_API_KEY: 'test-openai',
    FDC_API_KEY: 'test-fdc',
    OPENAI_MODEL: 'test-model',
    ALLOWED_ORIGINS: PAGES,
    DAILY_AI_CAP: '300',
    HOURLY_USDA_CAP: '800',
    AI_LIMITER: untouchable as Env['AI_LIMITER'],
    USDA_LIMITER: untouchable as Env['USDA_LIMITER'],
    CAPS: untouchable as Env['CAPS'],
    CACHE: untouchable as Env['CACHE'],
    // A test that needs the database passes testD1() from ./d1.ts.
    DB: untouchable as Env['DB'],
    MEDIA: untouchable as Env['MEDIA'],
    GOOGLE_CLIENT_ID: 'test-client',
    OWNER_EMAIL: 'owner@example.com',
    APP_ORIGIN: PAGES,
    ...overrides,
  }
}

export const post = (path: string, body: unknown, origin: string | null = PAGES) =>
  new Request(`https://worker.example${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

/** Bytes from ASCII strings and byte arrays, in order. */
export const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))

/** The first bytes of a real PNG and a real lossless WebP: enough for the magic-byte check. */
export const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13], 'IHDR')
export const WEBP = bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8L')
/** The first bytes of a real JPEG and a real WebM. */
export const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10], 'JFIF', [0])
export const WEBM = bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01])
/** The file-type box that MP4 and QuickTime files start with: its size, `ftyp`, the major brand, a minor version and one compatible brand. */
export const ftyp = (brand: string) => bytes([0, 0, 0, 0x14], 'ftyp', brand, [0, 0, 0, 0], brand)
export const MP4 = ftyp('isom')
export const MOV = ftyp('qt  ')

/** Readable streams whose length R2 knows: here, only the readable sides of TestFixedLengthStream. */
const knownLength = new WeakSet<ReadableStream>()

/** The Workers FixedLengthStream, which Node lacks: it passes bytes through and errors when more or fewer than `length` are written. */
export class TestFixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(length: number) {
    let seen = 0
    super({
      transform(chunk, controller) {
        seen += chunk.byteLength
        if (seen > length) throw new TypeError('Attempt to write too many bytes through a FixedLengthStream.')
        controller.enqueue(chunk)
      },
      flush() {
        if (seen < length) throw new TypeError('FixedLengthStream did not see all expected bytes before close().')
      },
    })
    knownLength.add(this.readable)
  }
}

/** An in-memory R2 bucket with the calls the Worker uses. Set failPut or failDelete to make those throw. */
export function fakeR2() {
  const objects = new Map<string, { data: Uint8Array; contentType: string | undefined }>()
  // Apart from `objects`, so tests can compare a stored object whole.
  const uploaded = new Map<string, Date>()
  const bucket = {
    objects,
    uploaded,
    failPut: false,
    failDelete: false,
    async put(key: string, value: Uint8Array | ArrayBuffer | ReadableStream<Uint8Array>, options?: { httpMetadata?: { contentType?: string } }) {
      if (bucket.failPut) throw new Error('R2 put failed')
      let data: Uint8Array
      if (value instanceof ReadableStream) {
        // Like R2: a stream needs a known length, and one that errors stores nothing.
        if (!knownLength.has(value)) throw new TypeError('Provided readable stream must have a known length')
        data = new Uint8Array(await new Response(value).arrayBuffer())
      } else {
        data = new Uint8Array(value)
      }
      objects.set(key, { data, contentType: options?.httpMetadata?.contentType })
      uploaded.set(key, new Date())
      return { key }
    },
    async get(key: string, options?: { range?: { offset: number; length: number } | { suffix: number } }) {
      const found = objects.get(key)
      if (!found) return null
      let data = found.data
      const range = options?.range
      if (range) {
        const [start, end] = 'suffix' in range ? [data.length - range.suffix, data.length] : [range.offset, range.offset + range.length]
        // Like R2: a range the object cannot satisfy is an error.
        if (start < 0 || start >= data.length || end > data.length) throw new Error('R2 range not satisfiable')
        data = data.slice(start, end)
      }
      return {
        key,
        body: new Blob([data]).stream(),
        arrayBuffer: async () => data.slice().buffer,
        httpMetadata: { contentType: found.contentType },
      }
    },
    async delete(keys: string | string[]) {
      if (bucket.failDelete) throw new Error('R2 delete failed')
      for (const key of [keys].flat()) objects.delete(key)
    },
    /** Like R2: keys in order, after `startAfter` or the cursor, `limit` to a page, and a cursor while the listing is truncated. */
    async list({ prefix = '', limit = 1000, cursor, startAfter }: { prefix?: string; limit?: number; cursor?: string; startAfter?: string } = {}) {
      const after = cursor ?? startAfter
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix) && (after === undefined || k > after)).sort()
      const page = keys.slice(0, limit)
      return {
        objects: page.map((key) => ({ key, uploaded: uploaded.get(key)! })),
        truncated: keys.length > page.length,
        cursor: keys.length > page.length ? page.at(-1) : undefined,
      }
    },
  }
  return bucket
}

/** An in-memory DurableObjectState with the storage calls the Worker uses. */
export function memoryState() {
  const data = new Map<string, unknown>()
  let alarm: number | null = null
  const storage = {
    data,
    async get<T>(key: string): Promise<T | undefined> {
      return data.get(key) as T | undefined
    },
    async put(key: string, value: unknown): Promise<void> {
      data.set(key, structuredClone(value))
    },
    async delete(key: string): Promise<boolean> {
      return data.delete(key)
    },
    largestList: 0,
    async list<T>(options: { limit?: number; startAfter?: string } = {}): Promise<Map<string, T>> {
      const keys = [...data.keys()].sort().filter((k) => options.startAfter === undefined || k > options.startAfter)
      const page = keys.slice(0, options.limit ?? keys.length)
      storage.largestList = Math.max(storage.largestList, page.length)
      return new Map(page.map((k) => [k, data.get(k)])) as Map<string, T>
    },
    async getAlarm(): Promise<number | null> {
      return alarm
    },
    async setAlarm(at: number | Date): Promise<void> {
      alarm = typeof at === 'number' ? at : at.getTime()
    },
  }
  return { storage } as unknown as DurableObjectState & { storage: typeof storage }
}

/** A namespace whose one object (by any name) is `instance`. */
export function namespaceFor(instance: { fetch(req: Request): Promise<Response> }) {
  return { idFromName: () => 'site-id', get: () => ({ fetch: (url: string, init?: RequestInit) => instance.fetch(new Request(url, init)) }) }
}

/** An env with working limiters, cap counter and cache, all in memory. */
export async function liveEnv(overrides: Partial<Env> = {}) {
  const { Caps } = await import('../src/caps.ts')
  const { ReplyCache } = await import('../src/cache.ts')
  const allow = { limit: async () => ({ success: true }) }
  const base = testEnv(overrides)
  const capsState = memoryState()
  const cacheState = memoryState()
  const env = testEnv({
    AI_LIMITER: allow as unknown as Env['AI_LIMITER'],
    USDA_LIMITER: allow as unknown as Env['USDA_LIMITER'],
    CAPS: namespaceFor(new Caps(capsState, base)) as unknown as Env['CAPS'],
    CACHE: namespaceFor(new ReplyCache(cacheState, base)) as unknown as Env['CACHE'],
    ...overrides,
  })
  return { env, capsState, cacheState }
}

/** A fetch stub that answers OpenAI Chat Completions with `content` as the model's JSON reply. */
export function openAIReply(content: unknown, status = 200) {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** The cache result the Worker logged for its last request ("HIT" or "MISS"). The response itself doesn't say. */
export function lastCache(log: { mock: { calls: unknown[][] } }): string | undefined {
  const last = log.mock.calls.at(-1)?.[0]
  return typeof last === 'string' ? (JSON.parse(last) as { cache?: string }).cache : undefined
}

/** One row per pair, smaller id first. Does nothing if the pair already has a row. Tests only: the app asks through an invite. */
export async function requestFriendship(db: D1Database, from: string, to: string, now: number): Promise<void> {
  const [a, b] = from < to ? [from, to] : [to, from]
  await db
    .prepare(
      `INSERT INTO friendships (user_a, user_b, status, requested_by, created_at)
       VALUES (?, ?, 'pending', ?, ?) ON CONFLICT (user_a, user_b) DO NOTHING`,
    )
    .bind(a, b, from, now)
    .run()
}

export const NOW = 1_800_000_000_000
export const WORKER = 'https://worker.example'
export const UNKNOWN_ID = '00000000-0000-0000-0000-000000000000'
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** The database, bucket and env of the running test, set by freshApp(). */
export let db: D1Database
export let media: ReturnType<typeof fakeR2>
export let env: Env

/** For beforeEach: an empty database and bucket, and a quiet log. */
export function freshApp() {
  db = testD1()
  media = fakeR2()
  env = testEnv({ DB: db, MEDIA: media as unknown as Env['MEDIA'] })
  // Every request writes a log line; keep test output quiet. Tests that read the lines spy again.
  vi.spyOn(console, 'log').mockImplementation(() => {})
}

export type Call = { body?: unknown; origin?: string | null; cookie?: string; base?: string }

export function request(method: string, path: string, { body, origin = PAGES, cookie, base = WORKER }: Call = {}): Request {
  const headers: Record<string, string> = {}
  if (origin) headers.Origin = origin
  if (cookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return new Request(`${base}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
}

export const call = (method: string, path: string, opts: Call = {}, e: Env = env, getKeys?: () => Promise<JsonWebKey[]>) =>
  handleApi(request(method, path, opts), e, NOW, getKeys)

export const count = async (table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n

export const addUser = (sub: string, name = sub) => createUser(db, { googleSub: sub, email: `${sub}@example.com`, name }, NOW)
export const cookieFor = async (user: User) => `${SESSION_COOKIE}=${await startSession(db, user.id, NOW)}`

export async function expectNotFound(res: Response) {
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({ error: 'not_found' })
}

export const ask = (from: User, to: User) => requestFriendship(db, from.id, to.id, NOW)
