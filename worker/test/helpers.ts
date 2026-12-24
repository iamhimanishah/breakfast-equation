import type { Env } from '../src/env.ts'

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

/** An in-memory R2 bucket with the calls the Worker uses. Set failPut or failDelete to make those throw. */
export function fakeR2() {
  const objects = new Map<string, { data: Uint8Array; contentType: string | undefined }>()
  const bucket = {
    objects,
    failPut: false,
    failDelete: false,
    async put(key: string, value: Uint8Array | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) {
      if (bucket.failPut) throw new Error('R2 put failed')
      objects.set(key, { data: new Uint8Array(value), contentType: options?.httpMetadata?.contentType })
      return { key }
    },
    async get(key: string) {
      const found = objects.get(key)
      if (!found) return null
      return {
        key,
        body: new Blob([found.data]).stream(),
        arrayBuffer: async () => found.data.slice().buffer,
        httpMetadata: { contentType: found.contentType },
      }
    },
    async delete(key: string) {
      if (bucket.failDelete) throw new Error('R2 delete failed')
      objects.delete(key)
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
