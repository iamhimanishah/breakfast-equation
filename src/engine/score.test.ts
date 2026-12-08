import { describe, expect, it } from 'vitest'
import { MACRO_TARGETS } from './targets.ts'
import { feeds, moodFor, venn1 } from './score.ts'
import { MICRO_KEYS, type MicroKey } from './types.ts'

describe('MACRO_TARGETS', () => {
  it('uses the Part 1 breakfast targets, each with a source', () => {
    expect(MACRO_TARGETS.protein).toMatchObject({ amount: 20, unit: 'g' })
    expect(MACRO_TARGETS.fiber).toMatchObject({ amount: 6, unit: 'g' })
    expect(MACRO_TARGETS.kcal).toMatchObject({ amount: 400, unit: 'kcal' })
    expect(MACRO_TARGETS.protein.sourceUrl).toMatch(/^https:\/\//)
    expect(MACRO_TARGETS.fiber.sourceUrl).toMatch(/^https:\/\//)
  })
})

const hits = (n: number) => Object.fromEntries(MICRO_KEYS.map((k, i) => [k, i < n])) as Record<MicroKey, boolean>

describe('venn1 and moodFor', () => {
  // Part 2: [recipe, protein, fiber, micros of 12, expected mood]
  const PART2: [number, number, number, number, string][] = [
    [1, 25.5, 15.0, 9, 'champion'],
    [2, 24.7, 12.5, 9, 'champion'],
    [3, 35.1, 15.3, 7, 'happy'],
    [4, 27.8, 8.3, 6, 'happy'],
    [5, 26.3, 10.4, 7, 'happy'],
    [6, 28.7, 7.6, 9, 'champion'],
    [7, 18.0, 9.3, 7, 'okay'],
    [8, 20.1, 8.5, 9, 'champion'],
    [9, 18.4, 9.7, 5, 'okay'],
    [10, 18.3, 11.9, 8, 'happy'],
  ]
  it.each(PART2)('#%i lights the right circles', (_n, protein, fiber, micros, mood) => {
    const v = venn1({ protein, fiber }, hits(micros))
    expect(v.microHits).toBe(micros)
    expect(moodFor(v.lit)).toBe(mood)
  })

  it('lights each circle at its exact target and not below', () => {
    expect(venn1({ protein: 20, fiber: 6 }, hits(8))).toEqual({ protein: true, fiber: true, micros: true, microHits: 8, lit: 3 })
    expect(venn1({ protein: 19.99, fiber: 5.99 }, hits(7))).toEqual({ protein: false, fiber: false, micros: false, microHits: 7, lit: 0 })
    expect(moodFor(0)).toBe('sleepy')
  })
})

describe('feeds (Venn 2)', () => {
  it.each([
    ['rolled oats', { protein: 5.3, carbs: 27.1, fat: 2.6, fiber: 4.0 }, [true, true, true]],
    ['soy milk', { protein: 2.6, carbs: 1.6, fat: 1.5, fiber: 0.5 }, [true, true, true]],
    ['ground flax', { protein: 1.3, carbs: 2.0, fat: 3.0, fiber: 1.9 }, [true, false, true]],
    ['almonds', { protein: 3.2, carbs: 3.2, fat: 7.5, fiber: 1.9 }, [true, false, true]],
    ['cocoa', { protein: 1.1, carbs: 3.1, fat: 0.7, fiber: 2.0 }, [true, true, false]],
    ['blackberries', { protein: 0.5, carbs: 3.2, fat: 0.2, fiber: 1.8 }, [false, true, false]],
    ['pea protein', { protein: 10.9 }, [true, false, false]],
    ['salt', {}, [false, false, false]],
  ] as const)('%s', (_name, nutrients, [protein, carbs, fat]) => {
    expect(feeds(nutrients)).toEqual({ protein, carbs, fat })
  })
})

describe('feeds boundaries', () => {
  it('feeds at exactly 12% of the energy and not just below', () => {
    // protein 3 g = 12 kcal, net carbs 22 g = 88 kcal: protein is exactly 12% of 100 kcal
    expect(feeds({ protein: 3, carbs: 22 }).protein).toBe(true)
    expect(feeds({ protein: 2.9, carbs: 22 }).protein).toBe(false)
  })

  it('feeds at exactly 1 g and not just below', () => {
    // fat is about 18% of the energy either way, so only the grams decide
    expect(feeds({ fat: 1, carbs: 10 }).fat).toBe(true)
    expect(feeds({ fat: 0.99, carbs: 9.9 }).fat).toBe(false)
  })
})
