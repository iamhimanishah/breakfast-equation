import { describe, expect, it, vi } from 'vitest'
import { siteCap, takeSlot, visitorLimit } from '../src/caps.ts'
import type { Env } from '../src/env.ts'
import { testEnv } from './helpers.ts'

const caps = { ai: 300, usda: 800 }
const at = (iso: string) => new Date(iso)

describe('takeSlot', () => {
  it('allows 300 AI calls in one UTC day and refuses the 301st until the next day', () => {
    const counts = new Map<string, number>()
    for (let i = 0; i < 300; i++) expect(takeSlot(counts, 'ai', at('2026-12-08T23:00:00Z'), caps)).toEqual({ ok: true })
    expect(takeSlot(counts, 'ai', at('2026-12-08T23:59:00Z'), caps)).toEqual({ ok: false, until: '2026-12-09T00:00:00.000Z' })
  })

  it('starts the next UTC day at zero and forgets the old day', () => {
    const counts = new Map<string, number>()
    for (let i = 0; i < 300; i++) takeSlot(counts, 'ai', at('2026-12-08T12:00:00Z'), caps)
    expect(takeSlot(counts, 'ai', at('2026-12-09T00:00:01Z'), caps)).toEqual({ ok: true })
    expect([...counts.keys()]).toEqual(['ai:2026-12-09'])
  })

  it('allows 800 USDA calls an hour and refuses the 801st until the next hour', () => {
    const counts = new Map<string, number>()
    for (let i = 0; i < 800; i++) takeSlot(counts, 'usda', at('2026-12-08T10:05:00Z'), caps)
    expect(takeSlot(counts, 'usda', at('2026-12-08T10:59:59Z'), caps)).toEqual({ ok: false, until: '2026-12-08T11:00:00.000Z' })
    expect(takeSlot(counts, 'usda', at('2026-12-08T11:00:00Z'), caps)).toEqual({ ok: true })
  })

  it('keeps AI and USDA counts apart', () => {
    const counts = new Map<string, number>()
    for (let i = 0; i < 300; i++) takeSlot(counts, 'ai', at('2026-12-08T10:00:00Z'), caps)
    expect(takeSlot(counts, 'usda', at('2026-12-08T10:00:00Z'), caps)).toEqual({ ok: true })
  })
})

const cors = { 'Access-Control-Allow-Origin': 'https://iamhimanishah.github.io' }

function bindings(allowed: boolean, take: { ok: true } | { ok: false; until: string }) {
  const limiter = { limit: vi.fn(async () => ({ success: allowed })) }
  const stubFetch = vi.fn(async () => Response.json(take))
  const ns = { idFromName: vi.fn(() => 'site-id'), get: vi.fn(() => ({ fetch: stubFetch })) }
  const env = testEnv({
    AI_LIMITER: limiter as unknown as Env['AI_LIMITER'],
    USDA_LIMITER: limiter as unknown as Env['USDA_LIMITER'],
    CAPS: ns as unknown as Env['CAPS'],
  })
  return { env, limiter, stubFetch }
}

describe('visitorLimit', () => {
  it('lets a call through when the visitor is under the limit', async () => {
    const { env, limiter } = bindings(true, { ok: true })
    expect(await visitorLimit(env, 'ai', '203.0.113.7', cors)).toBeNull()
    expect(limiter.limit).toHaveBeenCalledWith({ key: '203.0.113.7' })
  })

  it('answers 429 busy with CORS headers when the visitor is over the limit, without asking the site cap', async () => {
    const { env, stubFetch } = bindings(false, { ok: true })
    const res = await visitorLimit(env, 'ai', '203.0.113.7', cors)
    expect(res?.status).toBe(429)
    expect(res?.headers.get('Access-Control-Allow-Origin')).toBe(cors['Access-Control-Allow-Origin'])
    expect(await res?.json()).toMatchObject({ error: 'busy' })
    expect(stubFetch).not.toHaveBeenCalled()
  })
})

describe('siteCap', () => {
  it('lets a call through when the site cap has room', async () => {
    const { env } = bindings(true, { ok: true })
    expect(await siteCap(env, 'ai', cors)).toBeNull()
  })

  it('answers 429 paused with the time AI help comes back when the daily cap is used up', async () => {
    const { env } = bindings(true, { ok: false, until: '2026-12-09T00:00:00.000Z' })
    const res = await siteCap(env, 'ai', cors)
    expect(res?.status).toBe(429)
    expect(await res?.json()).toEqual({
      error: 'paused',
      message: 'AI help is paused until tomorrow. You can still pick a food or enter values by hand.',
      until: '2026-12-09T00:00:00.000Z',
    })
  })

  it('says brand search is paused for the hour when the USDA cap is used up', async () => {
    const { env } = bindings(true, { ok: false, until: '2026-12-08T11:00:00.000Z' })
    expect(await (await siteCap(env, 'usda', cors))?.json()).toMatchObject({ error: 'paused', message: expect.stringContaining('this hour') })
  })

  it('fails closed with 502 when the cap counter cannot be reached', async () => {
    const { env } = bindings(true, { ok: true })
    const broken = { idFromName: () => 'site-id', get: () => ({ fetch: async () => Promise.reject(new Error('DO down')) }) }
    const res = await siteCap({ ...env, CAPS: broken as unknown as Env['CAPS'] }, 'ai', cors)
    expect(res?.status).toBe(502)
    expect(await res?.json()).toMatchObject({ error: 'upstream', message: expect.stringContaining('AI help') })
    const usda = await siteCap({ ...env, CAPS: broken as unknown as Env['CAPS'] }, 'usda', cors)
    expect(await usda?.json()).toMatchObject({ error: 'upstream', message: expect.stringContaining('Brand search') })
  })
})
