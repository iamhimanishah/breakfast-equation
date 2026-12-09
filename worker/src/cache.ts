import type { Env } from './env.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const SWEEP_PAGE = 100

type Entry = { body: unknown; at: number }

export function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * A hex SHA-256 of the endpoint, mode and normalized text: the cache never sees the text itself.
 * Parse lines keep their case, because the site reads "T" as tablespoon and "t" as teaspoon.
 */
export async function cacheKey(endpoint: 'parse' | 'branded', mode: string, text: string): Promise<string> {
  const normalized = endpoint === 'parse' ? text.trim().replace(/\s+/g, ' ') : normalizeText(text)
  const bytes = new TextEncoder().encode(`${endpoint}|${mode}|${normalized}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The reply cache: one SQLite-backed Durable Object reached by name "site". Used instead of the
 * Cache API, which Cloudflare only promises on custom domains (the deploy guide uses workers.dev).
 */
export class ReplyCache {
  constructor(
    private readonly state: DurableObjectState,
    _env: Env,
  ) {}

  async fetch(req: Request): Promise<Response> {
    const { op, key, body } = (await req.json()) as { op: 'get' | 'put'; key: string; body?: unknown }
    if (op === 'put') {
      await this.state.storage.put(key, { body, at: Date.now() } satisfies Entry)
      if ((await this.state.storage.getAlarm()) === null) await this.state.storage.setAlarm(Date.now() + DAY_MS)
      return Response.json({ ok: true })
    }
    const entry = await this.state.storage.get<Entry>(key)
    if (!entry) return Response.json({ hit: false })
    if (Date.now() - entry.at >= DAY_MS) {
      await this.state.storage.delete(key)
      return Response.json({ hit: false })
    }
    return Response.json({ hit: true, body: entry.body })
  }

  /** Daily sweep of expired entries, a page at a time so a full day's cache never sits in memory at once. */
  async alarm(): Promise<void> {
    const now = Date.now()
    let startAfter: string | undefined
    for (;;) {
      const page = await this.state.storage.list<Entry>({ limit: SWEEP_PAGE, ...(startAfter ? { startAfter } : {}) })
      for (const [key, entry] of page) {
        if (now - entry.at >= DAY_MS) await this.state.storage.delete(key)
        startAfter = key
      }
      if (page.size < SWEEP_PAGE) break
    }
    if ((await this.state.storage.list({ limit: 1 })).size > 0) await this.state.storage.setAlarm(now + DAY_MS)
  }
}

/**
 * The cached reply for `key`, or a fresh one from `make`, stored only if `make` succeeds and
 * `keep` allows it. A cache that fails counts as a miss on get and is ignored on put, so it never
 * blocks a reply.
 */
export async function cached(
  env: Env,
  key: string,
  make: () => Promise<unknown>,
  keep: (body: unknown) => boolean = () => true,
): Promise<{ body: unknown; hit: boolean }> {
  const call = async (payload: unknown) => {
    const stub = env.CACHE.get(env.CACHE.idFromName('site'))
    return (await stub.fetch('https://cache/op', { method: 'POST', body: JSON.stringify(payload) })).json()
  }
  try {
    const found = (await call({ op: 'get', key })) as { hit: boolean; body?: unknown }
    if (found.hit) return { body: found.body, hit: true }
  } catch {
    // A broken cache is a miss.
  }
  const body = await make()
  if (!keep(body)) return { body, hit: false }
  try {
    await call({ op: 'put', key, body })
  } catch {
    // Not cached this time.
  }
  return { body, hit: false }
}
