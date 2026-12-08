import { describe, expect, it } from 'vitest'
import { loadFoods } from '../data/load-foods.ts'
import { analyzeRecipe } from './analyze.ts'
import { draftAssumptions, draftRecipe, toIngredients, withAmount, withCounted } from './draft.ts'
import { createMatcher } from './match.ts'
import { parseRecipe } from './parse.ts'
import { toGrams } from './units.ts'
import { PART2 } from './__fixtures__/part2-recipes.ts'
import { PART2_TEXT } from './__fixtures__/part2-text.ts'

const matcher = createMatcher(await loadFoods())
const draft = (text: string) => draftRecipe(parseRecipe(text), matcher)

describe('draftRecipe', () => {
  it('splits a list of foods into equal parts and says so', () => {
    const lines = draft('100 g mixed blueberries, blackberries and raspberries')
    expect(lines.map((l) => [l.food?.fdcId, l.amount, l.unit])).toEqual([
      [171711, 100 / 3, 'g'],
      [173946, 100 / 3, 'g'],
      [167755, 100 / 3, 'g'],
    ])
    expect(lines[0].assumptions).toContain('"mixed blueberries, blackberries and raspberries": split evenly into 3 parts')
    expect(new Set(lines.map((l) => l.id)).size).toBe(3)
    expect(lines.map((l) => l.split)).toEqual([
      { index: 1, of: 3 },
      { index: 2, of: 3 },
      { index: 3, of: 3 },
    ])
  })

  it('does not split when a part is not on the shortlist', () => {
    expect(draft('100 g blueberries and zorblax')).toHaveLength(1)
  })

  it('uses the portion the line names, such as "tbsp, ground"', () => {
    const [flax] = draft('1 tbsp ground flax')
    expect(flax.unit).toBe('tbsp, ground')
    const [whole] = draft('1 tbsp flaxseed')
    expect(whole.unit).toBe('tbsp')
  })

  it('does not count lines with no amount or marked optional, and says why', () => {
    const lines = draft('1 cup oats\nsalt to taste\n1 tbsp honey (optional)')
    expect(lines.map((l) => [l.counted, l.why])).toEqual([
      [true, undefined],
      [false, 'No amount given'],
      [false, 'Marked optional'],
    ])
    expect(draftAssumptions(lines)).toEqual(
      expect.arrayContaining(['salt to taste: not counted (No amount given)', '1 tbsp honey (optional): not counted (Marked optional)']),
    )
  })

  it('carries parse and match assumptions', () => {
    const lines = draft('2-3 tbsp maple syrup\n150 g quinoa')
    expect(draftAssumptions(lines)).toEqual([
      'maple syrup: 2 to 3 tbsp given; used 2.5',
      'quinoa: cooked quinoa assumed',
    ])
  })

  it('reports a ticked line with no amount instead of dropping it', () => {
    const lines = draft('1 cup milk\ncinnamon')
    lines[1].counted = true
    const r = analyzeRecipe(toIngredients(lines), 1)
    expect(r.complete).toBe(false)
    expect(r.errors).toEqual([{ name: 'cinnamon', message: 'No amount given' }])
  })

  it('never unticks a line when its amount is edited', () => {
    const [oats] = draft('40 g rolled oats')
    const cleared = withAmount(oats, undefined)
    expect(cleared.counted).toBe(true)
    expect(withAmount(cleared, 40)).toMatchObject({ counted: true, amount: 40 })
  })

  it('ticks a line that had no amount once one is typed, but leaves unticked lines alone', () => {
    const [, salt, honey] = draft('1 cup oats\nsalt to taste\n1 tbsp honey (optional)')
    expect(withAmount(salt, 0.4)).toMatchObject({ counted: true, why: undefined, amount: 0.4 })
    expect(withAmount(honey, 2)).toMatchObject({ counted: false, why: 'Marked optional', amount: 2 })
  })

  it('gives "optional" precedence over a missing amount', () => {
    const [, cinnamon] = draft('1 cup oats\noptional: cinnamon')
    expect(cinnamon).toMatchObject({ counted: false, why: 'Marked optional' })
    expect(withAmount(cinnamon, 1).counted).toBe(false)
  })

  it('treats a checkbox change as the person deciding', () => {
    const [, salt] = draft('1 cup oats\nsalt to taste')
    const unticked = withCounted(withCounted(salt, true), false)
    expect(unticked).toMatchObject({ counted: false, why: 'Unticked by you' })
    expect(withAmount(unticked, 0.4).counted).toBe(false)
  })

  it("uses each split food's own words for portion qualifiers", () => {
    const [straw, almonds] = draft('1 cup whole strawberries and sliced almonds')
    expect([straw.unit, almonds.unit]).toEqual(['cup, whole', 'cup, sliced'])
    expect(toGrams(straw.food!, straw.amount!, straw.unit)).toEqual({ grams: 72 })
    expect(toGrams(almonds.food!, almonds.amount!, almonds.unit)).toEqual({ grams: 46 })
  })

  it('shares a qualifier written once at the front with later parts that have none', () => {
    const [bananas, straw] = draft('1 cup sliced bananas and strawberries')
    expect([bananas.unit, straw.unit]).toEqual(['cup, sliced', 'cup, sliced'])
    const [walnuts, pecans] = draft('1 cup chopped walnuts and pecans')
    expect([walnuts.unit, pecans.unit]).toEqual(['cup, chopped', 'cup, chopped'])
  })

  it('retires the range note once the amount is edited', () => {
    const [syrup] = draft('2-3 tbsp maple syrup, plus 1 tbsp to serve')
    expect(syrup.assumptions).toContain('maple syrup: 2 to 3 tbsp given; used 2.5')
    const edited = withAmount(syrup, 2)
    expect(draftAssumptions([edited])).not.toContain('maple syrup: 2 to 3 tbsp given; used 2.5')
    // Other parse notes stay.
    expect(draftAssumptions([edited])).toContain('maple syrup: "plus 1 tbsp to serve" is not counted; add it as its own line to count it')
    expect(draftAssumptions([withAmount(syrup, 2.5)])).toContain('maple syrup: 2 to 3 tbsp given; used 2.5')
  })

  it('splits frozen fruit lines again', () => {
    expect(draft('1 cup frozen mango and pineapple').map((l) => l.food?.fdcId)).toEqual([169910, 169124])
    expect(draft('1/2 cup frozen cherries and blueberries').map((l) => l.food?.fdcId)).toEqual([171719, 171711])
  })

  it('makes engine ingredients, leaving uncounted lines uncounted', () => {
    const ingredients = toIngredients(draft('1 cup oats\nsalt to taste'))
    expect(ingredients.map((i) => [i.name, i.counted])).toEqual([
      ['oats', true],
      ['salt', false],
    ])
  })
})

const EXPECTED: Record<number, { protein: number; fiber: number; points: number }> = Object.fromEntries(
  PART2.map((r) => [r.n, r.expected]),
)

describe('Part 2 recipes pasted as text', () => {
  it.each(PART2_TEXT)('#$n parses, matches the fixture foods and reproduces the article', ({ n, text, flavors }) => {
    const lines = draft(text)
    for (const line of lines) {
      expect(line.amount, line.raw).toBeDefined()
      if (flavors.includes(line.name)) line.counted = false
    }
    const counted = lines.filter((l) => l.counted)
    const fixture = PART2[n - 1].ingredients.filter((i) => i.counted !== false)

    // Same foods in the same order, and grams within 2% (6 tbsp vs 90 ml of milk differ by 1.5%).
    expect(counted.map((l) => l.food?.fdcId)).toEqual(fixture.map((i) => i.food?.fdcId))
    counted.forEach((l, i) => {
      const ours = toGrams(l.food!, l.amount!, l.unit)
      const theirs = toGrams(fixture[i].food!, fixture[i].amount, fixture[i].unit)
      if ('error' in ours || 'error' in theirs) throw new Error(`${l.raw}: no grams`)
      expect(Math.abs(ours.grams - theirs.grams) / theirs.grams, l.raw).toBeLessThanOrEqual(0.02)
    })
    expect(counted.every((l) => l.match.confidence === 'high')).toBe(true)

    const r = analyzeRecipe(toIngredients(lines), 1)
    expect(r.errors).toEqual([])
    expect(Math.abs(r.perServing.protein - EXPECTED[n].protein)).toBeLessThanOrEqual(0.2)
    expect(Math.abs(r.perServing.fiber - EXPECTED[n].fiber)).toBeLessThanOrEqual(0.2)
    expect(r.points + (r.polyphenols ? 1 : 0)).toBe(EXPECTED[n].points)
  })
})
