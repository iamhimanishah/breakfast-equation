import { expect, test } from 'vitest'
import { food } from './__fixtures__/food-helper.ts'
import { analyzeRecipe } from './analyze.ts'

const oats = food({ name: 'Oats', per100g: { protein: 13.2 } })
const peaProtein = food({ name: 'Pea protein', per100g: { protein: 72.7 } })
const soy = food({ name: 'Soymilk', portions: [{ label: 'cup', grams: 243 }] })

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
