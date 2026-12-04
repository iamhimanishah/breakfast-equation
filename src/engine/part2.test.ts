import { expect, test } from 'vitest'
import { analyzeRecipe } from './analyze.ts'
import { PART2 } from './__fixtures__/part2-recipes.ts'
import { verifiedFood } from './__fixtures__/foods.ts'

const EXPECTED = [
  [1, 25.5, 15.0, 10, true], [2, 24.7, 12.5, 10, true], [3, 35.1, 15.3, 8, true], [4, 27.8, 8.3, 7, true], [5, 26.3, 10.4, 8, true],
  [6, 28.7, 7.6, 10, true], [7, 18.0, 9.3, 8, true], [8, 20.1, 8.5, 9, false], [9, 18.4, 9.7, 6, true], [10, 18.3, 11.9, 9, true],
] as const
test.each(EXPECTED)('Part 2 recipe #%i', (n, protein, fiber, points, polyphenols) => {
  const r = analyzeRecipe(PART2[n - 1].ingredients, 1)
  expect(r.errors).toEqual([])
  expect(Math.abs(r.perServing.protein - protein)).toBeLessThanOrEqual(0.2)
  expect(Math.abs(r.perServing.fiber - fiber)).toBeLessThanOrEqual(0.2)
  expect(r.points + (r.polyphenols ? 1 : 0)).toBe(points)
  expect(r.polyphenols).toBe(polyphenols)
})
test('#2 and #3 record the chia assumption', () => {
  for (const n of [2, 3]) expect(analyzeRecipe(PART2[n - 1].ingredients, 1).assumptions).toContain('chia: 1 tbsp = 12 g assumed (no USDA measure)')
})
test('baked oats with dairy milk score 9', () => {
  const dairy = PART2[0].ingredients.map(i => i.name === 'soy milk' ? { ...i, name: '2% milk', food: verifiedFood('dairy milk') } : i)
  const r = analyzeRecipe(dairy, 1); expect(r.points + 1).toBe(9)
})
