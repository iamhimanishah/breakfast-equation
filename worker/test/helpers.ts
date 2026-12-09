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
    ...overrides,
  }
}

export const post = (path: string, body: unknown, origin: string | null = PAGES) =>
  new Request(`https://worker.example${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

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
    async list<T>(): Promise<Map<string, T>> {
      return new Map(data) as Map<string, T>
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
