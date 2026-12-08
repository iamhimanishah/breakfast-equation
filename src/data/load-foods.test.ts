import { describe, expect, it, vi } from 'vitest'
import type { Food } from '../engine/index.ts'
import { createFoodLoader, loadFoods } from './load-foods.ts'

const oats: Food = { fdcId: 1, name: 'oats', source: 'sr_legacy', per100g: { kcal: 379 }, portions: [] }

describe('createFoodLoader', () => {
  it('downloads once when called twice', async () => {
    const load = vi.fn(async () => [oats])
    const loader = createFoodLoader(load)
    const [a, b] = await Promise.all([loader(), loader()])
    expect(await loader()).toBe(a)
    expect(b).toBe(a)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('tries again on the next call after a failed download', async () => {
    const load = vi
      .fn<() => Promise<Food[]>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([oats])
    const loader = createFoodLoader(load)
    await expect(loader()).rejects.toThrow('offline')
    await expect(loader()).resolves.toEqual([oats])
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('loadFoods', () => {
  it('returns the USDA foods followed by the label foods', async () => {
    const foods = await loadFoods()
    const sources = new Set(foods.map((f) => f.source))
    expect(sources).toEqual(new Set(['sr_legacy', 'foundation', 'label']))
    expect(foods.length).toBeGreaterThan(8000)
    expect(foods.at(-1)?.source).toBe('label')
    expect(foods[0].source).not.toBe('label')
  })
})

// Every .ts and .tsx file under src, as text. Vite (and Vitest) resolve this glob. Vite leaves the
// importing file out of its own glob, so the example strings in the test below don't trip the guard.
const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

// A static import of foods.json, with or without a path or a query such as ?raw.
const STATIC_FOODS_IMPORT = /\bfrom\s+['"](?:[^'"]*\/)?foods\.json(?:\?[^'"]*)?['"]/

describe('first page download', () => {
  it('spots static imports of foods.json, and only of foods.json', () => {
    expect(STATIC_FOODS_IMPORT.test("import foods from './foods.json'")).toBe(true)
    expect(STATIC_FOODS_IMPORT.test("import foods from '../data/foods.json'")).toBe(true)
    expect(STATIC_FOODS_IMPORT.test("import raw from './foods.json?raw'")).toBe(true)
    expect(STATIC_FOODS_IMPORT.test("import label from './label-foods.json'")).toBe(false)
    expect(STATIC_FOODS_IMPORT.test("await import('./foods.json')")).toBe(false)
  })

  it('has no static import of foods.json anywhere in src', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10)
    const offenders = Object.entries(sources)
      .filter(([, text]) => STATIC_FOODS_IMPORT.test(text))
      .map(([file]) => file)
    expect(offenders).toEqual([])
  })
})
