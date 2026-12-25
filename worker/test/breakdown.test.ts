import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTIONS } from '../../src/social/figure/actions.ts'
import type { Env } from '../src/env.ts'
import { handleApi } from '../src/social/api.ts'
import { BREAKDOWN_SCHEMA, breakdownPrompt, STEP_ACTIONS } from '../src/social/breakdown.ts'
import { createUser, giveBackAiUse, takeAiUse, type User } from '../src/social/db.ts'
import { SESSION_COOKIE, startSession } from '../src/social/session.ts'
import { testD1 } from './d1.ts'
import { liveEnv, openAIReply, PAGES, untouchable } from './helpers.ts'

const NOW = Date.UTC(2026, 11, 24, 12)
const DAY = '2026-12-24'
const TITLE = 'Secret oats'
const TEXT = 'Mash one banana. Stir in the oats.'
const LIMIT_MESSAGE = "You've used today's 10 AI breakdowns. Your steps are still here to edit."

const steps = (n: number, over: object = {}) => Array.from({ length: n }, (_, i) => ({ text: `Step ${i + 1}`, action: 'stir', ...over }))

let db: D1Database
let user: User
let cookie: string
let fetchMock: ReturnType<typeof vi.fn>
let log: ReturnType<typeof vi.spyOn>

beforeEach(async () => {
  db = testD1()
  user = await createUser(db, { googleSub: 'g-a', email: 'a@example.com', name: 'Ada' }, NOW)
  cookie = `${SESSION_COOKIE}=${await startSession(db, user.id, NOW)}`
  fetchMock = vi.fn(async () => openAIReply({ steps: steps(5) }))
  vi.stubGlobal('fetch', fetchMock)
  log = vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function setup(overrides: Partial<Env> = {}) {
  return liveEnv({ DB: db, ...overrides })
}

type Call = { body?: unknown; origin?: string; session?: string | null }

function call(env: Env, { body = { title: TITLE, text: TEXT }, origin = PAGES, session = cookie }: Call = {}) {
  const headers: Record<string, string> = { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' }
  if (session) headers.Cookie = session
  const req = new Request('https://worker.example/api/breakdown', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
  return handleApi(req, env, NOW)
}

const used = async () => (await db.prepare('SELECT count FROM ai_uses WHERE user_id = ? AND day = ?').bind(user.id, DAY).first<{ count: number }>())?.count ?? 0

async function setUsed(n: number) {
  await db.prepare('INSERT INTO ai_uses (user_id, day, count) VALUES (?, ?, ?)').bind(user.id, DAY, n).run()
}

describe('takeAiUse', () => {
  it('counts up to the limit and no further, per person and per day', async () => {
    const other = await createUser(db, { googleSub: 'g-b', email: 'b@example.com', name: 'Bo' }, NOW)
    expect(await takeAiUse(db, user.id, DAY, 2)).toBe(true)
    expect(await takeAiUse(db, user.id, DAY, 2)).toBe(true)
    expect(await takeAiUse(db, user.id, DAY, 2)).toBe(false)
    expect(await used()).toBe(2)
    expect(await takeAiUse(db, user.id, '2026-12-25', 2)).toBe(true)
    expect(await takeAiUse(db, other.id, DAY, 2)).toBe(true)
  })

  it('takes nothing when the limit is 0', async () => {
    expect(await takeAiUse(db, user.id, DAY, 0)).toBe(false)
    expect(await used()).toBe(0)
  })
})

describe('giveBackAiUse', () => {
  const countOf = async (userId: string, day: string) =>
    (await db.prepare('SELECT count FROM ai_uses WHERE user_id = ? AND day = ?').bind(userId, day).first<{ count: number }>())?.count

  it('gives back one use of that person on that day, never going below 0', async () => {
    const other = await createUser(db, { googleSub: 'g-b', email: 'b@example.com', name: 'Bo' }, NOW)
    await takeAiUse(db, user.id, DAY, 10)
    await takeAiUse(db, user.id, DAY, 10)
    await takeAiUse(db, user.id, '2026-12-25', 10)
    await takeAiUse(db, other.id, DAY, 10)
    await giveBackAiUse(db, user.id, DAY)
    expect(await used()).toBe(1)
    await giveBackAiUse(db, user.id, DAY)
    await giveBackAiUse(db, user.id, DAY)
    expect(await used()).toBe(0)
    expect(await countOf(user.id, '2026-12-25')).toBe(1)
    expect(await countOf(other.id, DAY)).toBe(1)
  })

  it('writes nothing for a day with no uses', async () => {
    await giveBackAiUse(db, user.id, DAY)
    expect(await countOf(user.id, DAY)).toBeUndefined()
  })
})

describe('POST /api/breakdown', () => {
  it('returns the validated steps, trimmed and with no extra fields, and counts one use', async () => {
    fetchMock.mockResolvedValue(openAIReply({ steps: steps(8, { text: `  ${'x'.repeat(200)}  `, note: 'extra' }) }))
    const { env } = await setup()
    const res = await call(env)
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(PAGES)
    expect(await res.json()).toEqual({ steps: Array.from({ length: 8 }, () => ({ text: 'x'.repeat(200), action: 'stir' })) })
    expect(await used()).toBe(1)
    const sent = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)
    expect(sent.response_format.json_schema).toMatchObject({ strict: true, schema: BREAKDOWN_SCHEMA })
    expect(sent.messages[1].content).toContain(TITLE)
    expect(sent.messages[1].content).toContain(TEXT)
  })

  it('gives the 11th call of the day 429 ai_limit without calling OpenAI or the site cap', async () => {
    const { env, capsState } = await setup()
    for (let i = 0; i < 10; i++) expect((await call(env)).status).toBe(200)
    fetchMock.mockClear()
    capsState.storage.data.clear()
    const res = await call(env)
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'ai_limit', message: LIMIT_MESSAGE })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(capsState.storage.data.size).toBe(0)
  })

  it('lets exactly one of ten parallel calls through at 9 used', async () => {
    await setUsed(9)
    // The site cap answers only once all ten are waiting on it, so all ten have read 9 before any takes a use.
    let release = () => {}
    const allWaiting = new Promise<void>((resolve) => (release = resolve))
    let waiting = 0
    const capFetch = async () => {
      if (++waiting === 10) release()
      await allWaiting
      return Response.json({ ok: true })
    }
    const CAPS = { idFromName: () => 'site', get: () => ({ fetch: capFetch }) } as unknown as Env['CAPS']
    const { env } = await setup({ CAPS })
    const results = await Promise.all(Array.from({ length: 10 }, () => call(env)))
    expect(results.map((r) => r.status).sort()).toEqual([200, ...Array(9).fill(429)])
    for (const res of results.filter((r) => r.status === 429)) expect(await res.json()).toMatchObject({ error: 'ai_limit' })
    // All ten passed the read, so it was the atomic take that stopped nine of them.
    expect(waiting).toBe(10)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await used()).toBe(10)
  })

  it.each([
    [undefined, 10],
    ['', 10],
    ['lots', 10],
    ['-1', 10],
    ['2.5', 10],
    ['3', 3],
  ])('reads DAILY_AI_PER_USER %j as a limit of %d', async (value, limit) => {
    await setUsed(limit - 1)
    const { env } = await setup({ DAILY_AI_PER_USER: value })
    expect((await call(env)).status).toBe(200)
    const res = await call(env)
    expect(await res.json()).toEqual({ error: 'ai_limit', message: LIMIT_MESSAGE.replace('10', String(limit)) })
  })

  it('treats DAILY_AI_PER_USER "0" as AI breakdowns turned off, before the site cap and OpenAI', async () => {
    const { env } = await setup({ DAILY_AI_PER_USER: '0', CAPS: untouchable as Env['CAPS'] })
    const res = await call(env)
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'ai_limit', message: 'AI breakdowns are turned off right now. Your steps are still here to edit.' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await used()).toBe(0)
  })

  it.each([
    ['4 steps', { steps: steps(4) }],
    ['9 steps', { steps: steps(9) }],
    ['the action wave', { steps: steps(5, { action: 'wave' }) }],
    ['the action bake', { steps: steps(5, { action: 'bake' }) }],
    ['text over 200', { steps: steps(5, { text: 'x'.repeat(201) }) }],
    ['blank text', { steps: steps(5, { text: '   ' }) }],
    ['text that is not a string', { steps: steps(5, { text: 7 }) }],
    ['a step that is not an object', { steps: [...steps(4), null] }],
    ['no steps', {}],
    ['a null reply', null],
  ])('answers 502 ai_unreadable to %s', async (_, reply) => {
    fetchMock.mockResolvedValue(openAIReply(reply))
    const { env } = await setup()
    const res = await call(env)
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ error: 'ai_unreadable' })
    // OpenAI answered and was paid, so the use counts.
    expect(await used()).toBe(1)
  })

  it.each([
    ['OpenAI answers 500', () => fetchMock.mockResolvedValue(openAIReply({}, 500))],
    ['OpenAI is unreachable', () => fetchMock.mockRejectedValue(new TypeError('fetch failed'))],
  ])('answers 502 ai_failed and gives the use back when %s', async (_, fail) => {
    fail()
    const { env } = await setup()
    const res = await call(env)
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ error: 'ai_failed' })
    expect(await used()).toBe(0)
  })

  it('at 9 used, gives the use back when OpenAI fails but not for an unusable reply', async () => {
    await setUsed(9)
    fetchMock.mockResolvedValueOnce(openAIReply({}, 500)).mockResolvedValueOnce(openAIReply({ steps: steps(4) }))
    const { env } = await setup()
    expect((await call(env)).status).toBe(502)
    expect(await used()).toBe(9)
    expect((await call(env)).status).toBe(502)
    expect(await used()).toBe(10)
    expect((await call(env)).status).toBe(429)
  })

  it('answers 429 busy when the visitor limiter refuses, keyed by IP, before the count or the cap', async () => {
    await setUsed(10)
    const limit = vi.fn(async () => ({ success: false }))
    const { env } = await setup({ AI_LIMITER: { limit } as unknown as Env['AI_LIMITER'], CAPS: untouchable as Env['CAPS'] })
    const res = await call(env)
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ error: 'busy' })
    expect(limit).toHaveBeenCalledWith({ key: '203.0.113.7' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("passes the site cap's answer through and takes no use", async () => {
    const { env } = await setup({ DAILY_AI_CAP: '0' })
    const res = await call(env)
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ error: 'paused', until: expect.any(String) })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await used()).toBe(0)
  })

  it.each([
    ['no title', { text: TEXT }],
    ['a blank title', { title: '  ', text: TEXT }],
    ['a title over 80', { title: 'x'.repeat(81), text: TEXT }],
    ['no text', { title: TITLE }],
    ['text over 4000', { title: TITLE, text: 'x'.repeat(4001) }],
    ['a title that is not a string', { title: 7, text: TEXT }],
    ['a body that is not JSON', 'nope'],
  ])('answers 400 bad_request to %s without spending anything', async (_, body) => {
    const { env } = await setup({ AI_LIMITER: untouchable as Env['AI_LIMITER'], CAPS: untouchable as Env['CAPS'] })
    const res = await call(env, { body })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'bad_request' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts a title of 80 and text of 4000, counted after trimming', async () => {
    const { env } = await setup()
    const res = await call(env, { body: { title: ` ${'t'.repeat(80)} `, text: `\n${'x'.repeat(4000)}\n` } })
    expect(res.status).toBe(200)
  })

  it('answers 401 signed_out without a session', async () => {
    const { env } = await setup({ AI_LIMITER: untouchable as Env['AI_LIMITER'], CAPS: untouchable as Env['CAPS'] })
    const res = await call(env, { session: null })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'signed_out' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a foreign origin before touching the database', async () => {
    const { env } = await setup({ DB: untouchable as Env['DB'] })
    const res = await call(env, { origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [200, 200],
    [500, 502],
  ])('logs no title, text or reply (OpenAI answers %d)', async (openAIStatus, status) => {
    fetchMock.mockResolvedValue(openAIReply({ steps: steps(5, { text: 'Secret reply' }) }, openAIStatus))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { env } = await setup()
    expect((await call(env)).status).toBe(status)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const lines = [...log.mock.calls, ...error.mock.calls].flat().join('\n')
    expect(lines).toContain('/api/breakdown')
    expect(lines).not.toMatch(/Secret|banana|Ada/)
  })

  it.each([
    ['OpenAI answered 500', openAIReply({}, 500)],
    ['wrong number of steps', openAIReply({ steps: steps(4) })],
  ])('logs why it answered 502: %s', async (why, reply) => {
    fetchMock.mockResolvedValue(reply)
    const { env } = await setup()
    expect((await call(env)).status).toBe(502)
    const line = String(log.mock.calls.at(-1)?.[0])
    expect(line).toContain(why)
    expect(line).not.toMatch(/Secret|banana|Ada/)
  })

  it('answers 413 too_large to a body over 32 KB without spending anything', async () => {
    const { env } = await setup({ AI_LIMITER: untouchable as Env['AI_LIMITER'], CAPS: untouchable as Env['CAPS'] })
    const res = await call(env, { body: { title: TITLE, text: TEXT, pad: 'x'.repeat(32 * 1024) } })
    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: 'too_large' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('breakdown prompt and schema', () => {
  it("offers exactly the site's actions minus wave", () => {
    expect([...STEP_ACTIONS]).toEqual(ACTIONS.filter((a) => a !== 'wave'))
    expect(BREAKDOWN_SCHEMA.properties.steps.items.properties.action.enum).toEqual([
      'chop', 'mash', 'stir', 'pour', 'toast', 'spread', 'crack', 'whisk', 'flip', 'sprinkle', 'serve',
    ])
    for (const action of STEP_ACTIONS) expect(breakdownPrompt(TITLE, TEXT).system).toContain(action)
    expect(breakdownPrompt(TITLE, TEXT).system).toContain('never drop one')
  })
})
