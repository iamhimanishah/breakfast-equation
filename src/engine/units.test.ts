import { expect, test } from 'vitest'
import { food } from './__fixtures__/food-helper.ts'
import { toGrams } from './units.ts'

const cocoa = food({ fdcId: 169593, portions: [{ label: 'cup', grams: 86 }, { label: 'tbsp', grams: 5.4 }] })
const flax = food({ fdcId: 169414, portions: [{ label: 'tbsp, whole', grams: 10.3 }, { label: 'tbsp, ground', grams: 7 }] })
const chia = food({ fdcId: 170554, portions: [{ label: 'oz', grams: 28.35 }] })
const soy = food({ fdcId: 175215, name: 'Soymilk', portions: [{ label: 'cup', grams: 243 }] })

test('grams pass through', () => expect(toGrams(cocoa, 40, 'g')).toEqual({ grams: 40 }))
test('USDA portion', () => expect(toGrams(cocoa, 1, 'tbsp')).toEqual({ grams: 5.4 }))
test('portion with a modifier', () => expect(toGrams(flax, 1, 'tbsp, ground')).toEqual({ grams: 7 }))
test('ml from the cup weight', () => expect((toGrams(soy, 90, 'ml') as { grams: number }).grams).toBeCloseTo(92.44, 2))
test('chia tbsp uses the documented fallback', () =>
  expect(toGrams(chia, 1, 'tbsp')).toEqual({ grams: 12, assumption: 'chia: 1 tbsp = 12 g assumed (no USDA measure)' }))
test('aliases', () => expect(toGrams(cocoa, 2, 'tablespoons')).toEqual({ grams: 10.8 }))
test('tbsp from a cup portion with a modifier', () =>
  expect(
    (toGrams(food({ fdcId: 170182, portions: [{ label: 'cup, chopped', grams: 109 }, { label: 'oz (19 halves)', grams: 28.35 }] }), 1, 'tbsp') as { grams: number }).grams,
  ).toBeCloseTo(6.8125, 4))
test('unknown unit is an error, not a guess', () =>
  expect(toGrams(soy, 1, 'banana')).toEqual({ error: 'No gram weight for "banana" of Soymilk' }))

test('a piece portion with a parenthetical size matches its bare name', () =>
  expect(toGrams(food({ fdcId: 173944, name: 'Bananas, raw', portions: [{ label: 'medium (7" to 7-7/8" long)', grams: 118 }] }), 1, 'medium')).toEqual({ grams: 118 }))
test.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])('prototype key "%s" is not a unit', (u) =>
  expect(toGrams(soy, 1, u)).toEqual({ error: `No gram weight for "${u}" of Soymilk` }))

test('volume derived from a modified portion records an assumption', () => {
  const pecans = food({ fdcId: 170182, name: 'Nuts, pecans', portions: [{ label: 'cup, chopped', grams: 109 }] })
  expect(toGrams(pecans, 1, 'tbsp')).toEqual({ grams: 6.8125, assumption: 'Nuts, pecans: tbsp derived from the USDA "cup, chopped" weight' })
})
test('volume derived from a plain portion needs no assumption', () => expect(toGrams(soy, 1, 'tbsp')).toEqual({ grams: 15.1875 }))
test.each([Number.NaN, -1, Number.POSITIVE_INFINITY])('amount %s is an error', (a) => expect(toGrams(cocoa, a, 'g')).toEqual({ error: 'Amount must be a non-negative number' }))

test('a count with no USDA weight asks for a size or unit', () =>
  expect(toGrams(soy, 1, '')).toEqual({ error: 'Pick a size or unit: USDA has no weight for a count of Soymilk' }))
