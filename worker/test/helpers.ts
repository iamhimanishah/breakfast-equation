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
    ...overrides,
  }
}

export const post = (path: string, body: unknown, origin: string | null = PAGES) =>
  new Request(`https://worker.example${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
