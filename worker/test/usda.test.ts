import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sample from './fixtures/branded-sample.json'
import worker from '../src/index.ts'
import { mapBranded, searchBranded } from '../src/usda.ts'
import { liveEnv, post, testEnv } from './helpers.ts'

const byId = (id: number) => sample.foods.find((f) => f.fdcId === id)

describe('mapBranded', () => {
  it('maps a gram-served result to a label food with its brand, values and serving portion', () => {
    expect(mapBranded(byId(9000001))).toEqual({
      fdcId: 9000001,
      name: 'VANILLA GREEK NONFAT YOGURT',
      source: 'label',
      brand: 'SAMPLE (Sample Dairy Co)',
      per100g: { kcal: 73, protein: 8, carbs: 8.67, fat: 0, calcium: 100 },
      portions: [{ label: 'container', grams: 150 }],
    })
  })

  it('reads GRM as grams, and names the portion "serving" when the household amount is not 1', () => {
    expect(mapBranded(byId(9000002))?.portions).toEqual([{ label: 'serving', grams: 170 }])
  })

  it('keeps a drink sold by volume, flagged per 100 ml, with an ml portion and its serving read as grams', () => {
    const oat = mapBranded(byId(9000003))
    expect(oat?.per100ml).toBe(true)
    expect(oat?.per100g.kcal).toBe(50)
    expect(oat?.portions).toEqual([
      { label: 'ml', grams: 1 },
      { label: 'cup', grams: 240 },
    ])
  })

  it('skips a result with no energy value', () => {
    expect(mapBranded(byId(9000004))).toBeUndefined()
    expect(mapBranded(byId(9000005))).toBeUndefined()
  })

  it('keeps values but adds no serving portion for an ounce-served result, and reads string numbers', () => {
    const bar = mapBranded(byId(9000006))
    expect(bar?.portions).toEqual([])
    expect(bar?.per100g.protein).toBe(7.5)
  })

  it('never puts NaN in a mapped food, and ignores junk', () => {
    for (const raw of sample.foods) {
      const food = mapBranded(raw)
      if (food) expect(JSON.stringify(food)).not.toContain('null')
      if (food) for (const v of Object.values(food.per100g)) expect(Number.isFinite(v)).toBe(true)
    }
    expect(mapBranded(null)).toBeUndefined()
    expect(mapBranded({ fdcId: 'x' })).toBeUndefined()
  })
})

describe('searchBranded', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn(async () => Response.json(sample))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('POSTs a Branded search with the key in a header and returns the mappable foods', async () => {
    const reply = await searchBranded('greek yogurt', testEnv())
    expect(reply.foods.map((f) => f.fdcId)).toEqual([9000001, 9000002, 9000003, 9000006])
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.nal.usda.gov/fdc/v1/foods/search')
    expect((init.headers as Record<string, string>)['X-Api-Key']).toBe('test-fdc')
    expect(JSON.parse(init.body as string)).toEqual({ query: 'greek yogurt', dataType: ['Branded'], pageSize: 8 })
  })

  it('throws on a USDA error, so the router answers 502', async () => {
    fetchMock.mockImplementation(async () => new Response('rate limited', { status: 429 }))
    await expect(searchBranded('greek yogurt', testEnv())).rejects.toThrow()
  })

  it('takes a USDA slot, not an AI one, through the router, and a cache hit takes none', async () => {
    const { env, capsState } = await liveEnv()
    const first = await worker.fetch(post('/branded', { mode: 'search', query: 'greek yogurt' }), env)
    expect(first.status).toBe(200)
    expect(((await first.json()) as { foods: unknown[] }).foods).toHaveLength(4)
    const counts = capsState.storage.data.get('counts') as Record<string, number>
    expect(Object.keys(counts).some((k) => k.startsWith('usda:'))).toBe(true)
    expect(Object.keys(counts).some((k) => k.startsWith('ai:'))).toBe(false)
    const second = await worker.fetch(post('/branded', { mode: 'search', query: 'Greek  yogurt' }), env)
    expect(second.headers.get('X-Cache')).toBe('HIT')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('names brand search, not AI help, when USDA fails', async () => {
    fetchMock.mockImplementation(async () => new Response('down', { status: 503 }))
    const { env } = await liveEnv()
    const res = await worker.fetch(post('/branded', { mode: 'search', query: 'greek yogurt' }), env)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({
      error: 'upstream',
      message: "Brand search isn't available right now. You can still pick a food or enter values by hand.",
    })
  })
})

