import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { buildFoods, writeFoods } from './build-usda.ts'

const dirs = {
  srLegacy: new URL('./__fixtures__/sr/', import.meta.url).pathname,
  foundation: new URL('./__fixtures__/foundation/', import.meta.url).pathname,
}
const foods = buildFoods(dirs)
const byId = (id: number) => foods.find((f) => f.fdcId === id)!

test('SR food gets per100g by nutrient_nbr and portions', () => {
  const flax = byId(170554)
  expect(flax.name).toBe('Seeds, flaxseed')
  expect(flax.source).toBe('sr_legacy')
  expect(flax.per100g).toEqual({
    kcal: 534,
    protein: 18.29,
    carbs: 28.88,
    fat: 42.16,
    fiber: 27.3,
    iron: 5.73,
    omega3: 22.813,
  })
  expect(flax.omega3Basis).toBe('n3')
  expect(flax.portions).toEqual([
    { label: 'tbsp', grams: 10.3 },
    { label: 'cup, ground', grams: 168 },
  ])
})

test('a nutrient absent in the CSV is absent in per100g', () => {
  const oil = byId(168913)
  expect('protein' in oil.per100g).toBe(false)
  expect('omega3' in oil.per100g).toBe(false)
  expect(oil.omega3Basis).toBeUndefined()
})

test('portion labels: unit name, modifier when undetermined, grams per one unit, bad rows skipped', () => {
  expect(byId(168913).portions).toEqual([
    { label: 'tablespoon', grams: 13.5 },
    { label: 'tbsp', grams: 13.5 },
  ])
})

test('a Foundation food with only nutrient 957 has kcal', () => {
  const walnuts = byId(2000001)
  expect(walnuts.source).toBe('foundation')
  expect(walnuts.per100g.kcal).toBe(654)
})

test('208 wins over 957 when both exist', () => {
  expect(byId(2000002).per100g.kcal).toBe(61)
})

test("omega3Basis is 'total' when only 619 exists", () => {
  const walnuts = byId(2000001)
  expect(walnuts.per100g.omega3).toBe(9.08)
  expect(walnuts.omega3Basis).toBe('total')
  expect(walnuts.portions).toEqual([{ label: 'cup, chopped', grams: 120 }])
})

test('non-foundation data types in the Foundation folder are ignored', () => {
  expect(foods.map((f) => f.fdcId)).toEqual([168913, 170554, 175167, 2000001, 2000002])
})

test('nutrient values and portion grams are rounded to 4 decimals', () => {
  const salmon = byId(175167)
  expect(salmon.per100g).toEqual({ kcal: 208, protein: 20.42, iron: 12.3457 })
  expect(salmon.portions).toEqual([
    { label: 'fillet', grams: 178 },
    { label: 'cup', grams: 33.3333 },
  ])
})

test('two runs give byte-identical JSON', () => {
  const out = mkdtempSync(join(tmpdir(), 'usda-'))
  writeFoods(buildFoods(dirs), join(out, 'a.json'))
  writeFoods(buildFoods(dirs), join(out, 'b.json'))
  const a = readFileSync(join(out, 'a.json'), 'utf8')
  expect(a).toBe(readFileSync(join(out, 'b.json'), 'utf8'))
  expect(a).not.toContain('\n  ')
})
