import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index.ts'
import { estimateFood } from '../src/estimate.ts'
import { UnreadableError } from '../src/errors.ts'
import { liveEnv, openAIReply, post, testEnv } from './helpers.ts'

const nulls = {
  kcal: null, protein: null, carbs: null, fat: null, fiber: null, iron: null, calcium: null, magnesium: null, potassium: null,
  vitaminD: null, b12: null, vitaminA: null, vitaminC: null, vitaminE: null, zinc: null, selenium: null, omega3: null,
}
const REPLY = { per100g: { ...nulls, kcal: 120, protein: 9, carbs: 14 }, portion: { label: 'cup', grams: 150 }, assumptions: ['typical flavored cultured dairy'] }

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => openAIReply(REPLY))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('estimateFood', () => {
  it('maps the AI reply to an estimate food with no nulls, its portion, a negative id and no name', async () => {
    const { food, assumptions } = await estimateFood('Siggis Vanilla Skyr Tub', testEnv())
    expect(food).toMatchObject({ name: '', source: 'estimate', per100g: { kcal: 120, protein: 9, carbs: 14 }, portions: [{ label: 'cup', grams: 150 }] })
    expect(food.per100g).not.toHaveProperty('fat')
    expect(food.fdcId).toBeLessThan(-1_000_000)
    expect(assumptions).toEqual(['typical flavored cultured dairy'])
  })

  it('gives the same id for the same product however it is typed', async () => {
    const a = await estimateFood('Siggis Vanilla Skyr', testEnv())
    const b = await estimateFood('  siggis vanilla  SKYR ', testEnv())
    expect(a.food.fdcId).toBe(b.food.fdcId)
  })

  it('rejects values outside what a food can have', async () => {
    for (const per100g of [{ ...nulls, kcal: 950 }, { ...nulls, kcal: 100, protein: -1 }, { ...nulls, kcal: 100, calcium: 1200 }, { ...nulls, kcal: 100, protein: 500 }, { ...nulls, kcal: 100, fiber: 101 }]) {
      fetchMock.mockImplementation(async () => openAIReply({ ...REPLY, per100g }))
      await expect(estimateFood('x', testEnv())).rejects.toThrow(UnreadableError)
    }
  })

  it('rejects an estimate with no energy value', async () => {
    fetchMock.mockImplementation(async () => openAIReply({ ...REPLY, per100g: { ...nulls, protein: 5 } }))
    await expect(estimateFood('x', testEnv())).rejects.toThrow(UnreadableError)
  })

  it('keeps at most 5 assumptions, each up to 200 characters', async () => {
    const short = Array.from({ length: 8 }, (_, i) => `guess ${i}`)
    fetchMock.mockImplementation(async () => openAIReply({ ...REPLY, assumptions: ['a'.repeat(201), ...short] }))
    expect((await estimateFood('x', testEnv())).assumptions).toEqual(short.slice(0, 5))
  })

  it('drops an assumption that repeats the product name', async () => {
    fetchMock.mockImplementation(async () => openAIReply({ ...REPLY, assumptions: ['Siggis Vanilla Skyr is a skyr', 'tub size varies'] }))
    expect((await estimateFood('siggis vanilla skyr', testEnv())).assumptions).toEqual(['tub size varies'])
  })
})

describe('POST /branded estimate through the router', () => {
  it('returns the query as the name, keeps it out of the cache, and takes an AI slot', async () => {
    const { env, cacheState, capsState } = await liveEnv()
    const res = await worker.fetch(post('/branded', { mode: 'estimate', query: 'Siggis Vanilla Skyr Tub' }), env)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { food: { name: string } }
    expect(body.food.name).toBe('Siggis Vanilla Skyr Tub')
    expect(JSON.stringify([...cacheState.storage.data.values()]).toLowerCase()).not.toContain('skyr')
    const counts = capsState.storage.data.get('counts') as Record<string, number>
    expect(Object.keys(counts).some((k) => k.startsWith('ai:'))).toBe(true)
  })

  it('gives a second visitor their own wording from a cache hit', async () => {
    const { env } = await liveEnv()
    await worker.fetch(post('/branded', { mode: 'estimate', query: 'Siggis Vanilla Skyr Tub' }), env)
    const res = await worker.fetch(post('/branded', { mode: 'estimate', query: 'siggis vanilla skyr tub' }), env)
    expect(res.headers.get('X-Cache')).toBe('HIT')
    expect(((await res.json()) as { food: { name: string } }).food.name).toBe('siggis vanilla skyr tub')
  })
})
