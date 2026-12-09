import { expect, test } from 'vitest'
import { food } from './__fixtures__/food-helper.ts'
import { analyzeRecipe } from './analyze.ts'
import { DEFAULT_TARGETS } from './targets.ts'

const oats = food({ fdcId: 1, name: 'Oats', per100g: { protein: 13.2 } })
const peaProtein = food({ fdcId: 2, name: 'Pea protein', per100g: { protein: 72.7 } })
const soy = food({ fdcId: 3, name: 'Soymilk', portions: [{ label: 'cup', grams: 243 }] })

test('totals, per serving and lines', () => {
  const r = analyzeRecipe([{ name: 'oats', food: oats, amount: 100, unit: 'g' }], 2)
  expect(r.totals.protein).toBeCloseTo(13.2)
  expect(r.perServing.protein).toBeCloseTo(6.6)
  expect(r.lines[0]).toMatchObject({ name: 'oats', grams: 100 })
})

test('an unlisted nutrient counts as 0 with one assumption', () => {
  const r = analyzeRecipe(
    [
      { name: 'pea', food: peaProtein, amount: 30, unit: 'g' },
      { name: 'pea again', food: peaProtein, amount: 10, unit: 'g' },
    ],
    1,
  )
  expect(Number.isNaN(r.totals.b12)).toBe(false)
  expect(r.assumptions.filter((a) => a.includes('lists no vitamin B12'))).toHaveLength(1)
})

test('bad line goes to errors, the rest is computed', () => {
  const r = analyzeRecipe(
    [
      { name: 'oats', food: oats, amount: 40, unit: 'g' },
      { name: '1 soy', food: soy, amount: 1, unit: 'banana' },
    ],
    1,
  )
  expect(r.errors).toEqual([{ name: '1 soy', message: 'No gram weight for "banana" of Soymilk' }])
  expect(r.totals.protein).toBeCloseTo(5.28)
})

test.each([0, -1, Number.NaN])('servings %s throws', (s) =>
  expect(() => analyzeRecipe([], s)).toThrow(new RangeError('servings must be a positive number')),
)

test('uncounted flavoring still lights the badge and adds nothing', () => {
  const r = analyzeRecipe(
    [
      { name: 'oats', food: oats, amount: 40, unit: 'g' },
      { name: 'cardamom', amount: 0.25, unit: 'tsp', counted: false },
    ],
    1,
  )
  expect(r.polyphenols).toBe(true)
  expect(r.totals.protein).toBeCloseTo(5.28)
  expect(r.errors).toEqual([])
})

test('a counted line with no food goes to errors', () => {
  const r = analyzeRecipe([{ name: 'oats', amount: 40, unit: 'g' }], 1)
  expect(r.errors).toEqual([{ name: 'oats', message: 'No food matched for "oats"' }])
  expect(r.lines).toEqual([])
})

test('hits use >= against the target and points count them', () => {
  const atTarget = food({ fdcId: 4, name: 'Iron food', per100g: { iron: DEFAULT_TARGETS.iron.amount, zinc: 100 } })
  const r = analyzeRecipe([{ name: 'x', food: atTarget, amount: 100, unit: 'g' }], 1)
  expect(r.hits.iron).toBe(true)
  expect(r.hits.zinc).toBe(true)
  expect(r.hits.calcium).toBe(false)
  expect(r.points).toBe(2)
  const below = analyzeRecipe([{ name: 'x', food: atTarget, amount: 99.9, unit: 'g' }], 1)
  expect(below.hits.iron).toBe(false)
})

test('a custom targets argument is honored', () => {
  const f = food({ fdcId: 5, name: 'Some food', per100g: { iron: 1 } })
  const targets = { ...DEFAULT_TARGETS, iron: { amount: 1, unit: 'mg', sourceUrl: 'https://example.com' } }
  const ing = [{ name: 'x', food: f, amount: 100, unit: 'g' }]
  expect(analyzeRecipe(ing, 1, targets).hits.iron).toBe(true)
  expect(analyzeRecipe(ing, 1).hits.iron).toBe(false)
})

test('the badge lights when only food.name matches', () => {
  const f = food({ fdcId: 6, name: 'Cocoa powder' })
  const r = analyzeRecipe([{ name: 'my dark stuff', food: f, amount: 5, unit: 'g' }], 1)
  expect(r.polyphenols).toBe(true)
})

test('vitaminAInIUOnly gives the IU assumption and no unlisted vitamin A one', () => {
  const f = food({ fdcId: 7, name: 'IU food', vitaminAInIUOnly: true })
  const r = analyzeRecipe([{ name: 'x', food: f, amount: 10, unit: 'g' }], 1)
  expect(r.assumptions).toContain('IU food gives vitamin A only in IU; counted as 0')
  expect(r.assumptions.some((a) => a.includes('lists no vitamin A'))).toBe(false)
})

test('omega3Basis total gives its assumption', () => {
  const f = food({ fdcId: 8, name: 'Flax', omega3Basis: 'total', per100g: { omega3: 20 } })
  const r = analyzeRecipe([{ name: 'x', food: f, amount: 10, unit: 'g' }], 1)
  expect(r.assumptions).toContain('Flax: omega-3 uses total 18:3')
})

test('carbs stored as 0 from a negative USDA value give their assumption and add 0', () => {
  const f = food({ fdcId: 9, name: 'Chicken drumstick', source: 'foundation', carbsFromNegative: -0.475, per100g: { carbs: 0, protein: 18.1 } })
  const r = analyzeRecipe([{ name: 'x', food: f, amount: 200, unit: 'g' }], 1)
  expect(r.totals.carbs).toBe(0)
  expect(r.assumptions).toContain('Chicken drumstick: USDA lists carbs as -0.475 g per 100 g (a small negative from how USDA calculates carbs); counted as 0')
})

test('a NaN amount is an error, never NaN totals', () => {
  const r = analyzeRecipe([{ name: 'oats', food: oats, amount: NaN, unit: 'g' }], 1)
  expect(r.errors).toEqual([{ name: 'oats', message: 'No amount given' }])
  expect(r.totals.protein).toBe(0)
  expect(r.lines).toEqual([])
})

test('a negative amount is an error and is skipped', () => {
  const r = analyzeRecipe(
    [
      { name: 'oats', food: oats, amount: -5, unit: 'g' },
      { name: 'oats ok', food: oats, amount: 100, unit: 'g' },
    ],
    1,
  )
  expect(r.errors).toEqual([{ name: 'oats', message: 'Amount must be a non-negative number' }])
  expect(r.totals.protein).toBeCloseTo(13.2)
})

test('non-finite servings throw', () => {
  expect(() => analyzeRecipe([], Infinity)).toThrow(new RangeError('servings must be a positive number'))
  expect(() => analyzeRecipe([], NaN)).toThrow(RangeError)
})

test('complete is true only when no line has an error', () => {
  const ok = analyzeRecipe([{ name: 'oats', food: oats, amount: 40, unit: 'g' }], 1)
  expect(ok.complete).toBe(true)
  const bad = analyzeRecipe([{ name: 'oats', food: oats, amount: 40, unit: 'g' }, { name: '1 soy', food: soy, amount: 1, unit: 'banana' }], 1)
  expect(bad.complete).toBe(false)
})

test('says which source each counted line\'s numbers came from', () => {
  const est = { fdcId: -1000123, name: 'skyr', source: 'estimate' as const, per100g: { kcal: 100 }, portions: [] }
  const usda = { fdcId: 1, name: 'oats', source: 'sr_legacy' as const, per100g: { kcal: 379 }, portions: [] }
  const r = analyzeRecipe(
    [
      { name: 'skyr', food: est, amount: 150, unit: 'g', counted: true },
      { name: 'skyr', food: usda, amount: 40, unit: 'g', counted: true },
    ],
    1,
  )
  expect(r.lines.map((l) => l.source)).toEqual(['estimate', 'sr_legacy'])
})
