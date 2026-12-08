import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
  const flax = byId(169414)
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
  expect(foods.map((f) => f.fdcId)).toEqual([168462, 168913, 169414, 170393, 172336, 175167, 2000001, 2000002, 2000006])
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

test('writes one food per line so data refreshes show reviewable diffs', () => {
  const out = mkdtempSync(join(tmpdir(), 'usda-'))
  const foods = buildFoods(dirs)
  writeFoods(foods, join(out, 'f.json'))
  const text = readFileSync(join(out, 'f.json'), 'utf8')
  const lines = text.trimEnd().split('\n')
  expect(lines).toHaveLength(foods.length + 2)
  expect(lines[0]).toBe('[')
  expect(lines.at(-1)).toBe(']')
  expect(JSON.parse(lines[1].replace(/,$/, '')).fdcId).toBe(foods[0].fdcId)
  expect(JSON.parse(text)).toEqual(foods)
})

test('negative carbs (by difference) are stored as 0 and the USDA value is kept for the assumption', () => {
  const drumstick = byId(2000006)
  expect(drumstick.per100g.carbs).toBe(0)
  expect(drumstick.carbsFromNegative).toBe(-0.475)
})

test('positive carbs are stored as is, with no flag', () => {
  const yogurt = byId(2000002)
  expect(yogurt.per100g.carbs).toBe(3.66)
  expect(yogurt.carbsFromNegative).toBeUndefined()
})

test('a food with vitamin A only in IU is flagged and the IU value is not stored', () => {
  const carrots = byId(170393)
  expect(carrots.vitaminAInIUOnly).toBe(true)
  expect('vitaminA' in carrots.per100g).toBe(false)
})

test('a food with 320 is not flagged, and 320 is used', () => {
  const spinach = byId(168462)
  expect(spinach.vitaminAInIUOnly).toBeUndefined()
  expect(spinach.per100g.vitaminA).toBe(469)
})

test("851 wins over 619 when both exist, with omega3Basis 'n3'", () => {
  const canola = byId(172336)
  expect(canola.per100g.omega3).toBe(9.137)
  expect(canola.omega3Basis).toBe('n3')
})

function copyFixture(edit: (dir: string) => void) {
  const d = mkdtempSync(join(tmpdir(), 'usda-bad-'))
  cpSync(dirs.srLegacy, join(d, 'sr'), { recursive: true })
  cpSync(dirs.foundation, join(d, 'foundation'), { recursive: true })
  edit(d)
  return { srLegacy: join(d, 'sr'), foundation: join(d, 'foundation') }
}

test('a missing required column throws naming the file and column', () => {
  const bad = copyFixture((d) =>
    writeFileSync(join(d, 'sr', 'food_nutrient.csv'), '"id","fdc_id","nutrient_id"\n"1","170393","1104"\n'),
  )
  expect(() => buildFoods(bad)).toThrow(/food_nutrient\.csv.*amount/)
})

test('a run that matches zero foods throws', () => {
  const bad = copyFixture((d) =>
    writeFileSync(join(d, 'foundation', 'food.csv'), '"fdc_id","data_type","description"\n"1","sample_food","x"\n'),
  )
  expect(() => buildFoods(bad)).toThrow(/no foods/i)
})
