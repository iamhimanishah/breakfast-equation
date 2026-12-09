import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReplyCache, cacheKey, cached } from '../src/cache.ts'
import type { Env } from '../src/env.ts'
import { memoryState, namespaceFor, testEnv } from './helpers.ts'

describe('cacheKey', () => {
  it('ignores case and extra spaces for brand queries', async () => {
    expect(await cacheKey('branded', 'search', 'Chobani  Vanilla ')).toBe(await cacheKey('branded', 'search', 'chobani vanilla'))
  })

  it('keeps case for parse lines, where T is a tablespoon and t a teaspoon, but ignores extra spaces', async () => {
    expect(await cacheKey('parse', '', '1 T unfamiliar food')).not.toBe(await cacheKey('parse', '', '1 t unfamiliar food'))
    expect(await cacheKey('parse', '', ' 1 T  unfamiliar food ')).toBe(await cacheKey('parse', '', '1 T unfamiliar food'))
  })

  it('differs by endpoint and by mode', async () => {
    const parse = await cacheKey('parse', '', 'oat milk')
    expect(await cacheKey('branded', '', 'oat milk')).not.toBe(parse)
    expect(await cacheKey('branded', 'search', 'oat milk')).not.toBe(await cacheKey('branded', 'estimate', 'oat milk'))
  })

  it('is 64 hex characters and holds no text from the line', async () => {
    const key = await cacheKey('parse', '', 'juice of half a lemon')
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(key).not.toContain('lemon')
  })
})

describe('cached', () => {
  let state: ReturnType<typeof memoryState>
  let env: Env

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-08T10:00:00Z'))
    state = memoryState()
    const cache = new ReplyCache(state, testEnv())
    env = testEnv({ CACHE: namespaceFor(cache) as unknown as Env['CACHE'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('makes a reply once and serves the second call from the cache', async () => {
    const make = vi.fn(async () => ({ amount: 1, unit: 'tbsp' }))
    expect(await cached(env, 'k1', make)).toEqual({ body: { amount: 1, unit: 'tbsp' }, hit: false })
    expect(await cached(env, 'k1', make)).toEqual({ body: { amount: 1, unit: 'tbsp' }, hit: true })
    expect(make).toHaveBeenCalledTimes(1)
  })

  it('treats an entry older than 24 hours as a miss and deletes it', async () => {
    await cached(env, 'k1', async () => 'old')
    vi.setSystemTime(new Date('2026-12-09T11:00:00Z'))
    const make = vi.fn(async () => 'new')
    expect(await cached(env, 'k1', make)).toEqual({ body: 'new', hit: false })
    expect(make).toHaveBeenCalledTimes(1)
  })

  it('stores nothing when making the reply fails', async () => {
    await expect(cached(env, 'k1', async () => Promise.reject(new Error('upstream down')))).rejects.toThrow('upstream down')
    expect(state.storage.data.size).toBe(0)
  })

  it('sweeps expired entries in its alarm and keeps fresh ones', async () => {
    await cached(env, 'old', async () => 1)
    vi.setSystemTime(new Date('2026-12-09T09:00:00Z'))
    await cached(env, 'fresh', async () => 2)
    vi.setSystemTime(new Date('2026-12-09T11:00:00Z'))
    await new ReplyCache(state, testEnv()).alarm()
    expect([...state.storage.data.keys()]).toEqual(['fresh'])
  })

  it('still answers from make when the cache itself fails, and reports a miss', async () => {
    const broken = { idFromName: () => 'site-id', get: () => ({ fetch: async () => Promise.reject(new Error('DO down')) }) }
    const make = vi.fn(async () => 'fresh')
    expect(await cached(testEnv({ CACHE: broken as unknown as Env['CACHE'] }), 'k1', make)).toEqual({ body: 'fresh', hit: false })
  })

  it('sets a sweep alarm with the first entry', async () => {
    expect(await state.storage.getAlarm()).toBeNull()
    await cached(env, 'k1', async () => 1)
    expect(await state.storage.getAlarm()).toBe(Date.now() + 24 * 60 * 60 * 1000)
  })

  it('sweeps in pages, keeps fresh entries, and re-arms only while entries remain', async () => {
    for (let i = 0; i < 250; i++) await state.storage.put(`old${String(i).padStart(3, '0')}`, { body: i, at: Date.now() })
    vi.setSystemTime(new Date('2026-12-09T09:00:00Z'))
    await cached(env, 'fresh', async () => 2)
    vi.setSystemTime(new Date('2026-12-09T11:00:00Z'))
    const cache = new ReplyCache(state, testEnv())
    await cache.alarm()
    expect([...state.storage.data.keys()]).toEqual(['fresh'])
    expect(state.storage.largestList).toBeLessThanOrEqual(100)
    expect(await state.storage.getAlarm()).toBe(Date.now() + 24 * 60 * 60 * 1000)
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    await state.storage.setAlarm(0)
    await cache.alarm()
    expect(state.storage.data.size).toBe(0)
    expect(await state.storage.getAlarm()).toBe(0)
  })
})

