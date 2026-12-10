import { describe, expect, it } from 'vitest'
import { type AssumptionGroup, groupAssumptions } from './assumptions.ts'
import type { Food } from './types.ts'

const food = (fdcId: number, name: string, source: Food['source'] = 'sr_legacy'): Food => ({ fdcId, name, source, per100g: { kcal: 1 }, portions: [] })
const soy = food(175215, 'Soymilk (all flavors), unsweetened')
const lines = [
  { name: 'soy milk', food: soy },
  { name: 'pea protein powder', food: food(2586352, 'PEA PROTEIN 24 G PROTEIN POWDER', 'label') },
  { name: 'my granola', food: food(-1, 'My granola', 'manual') },
]

// Most tests check the groups' contents; the key test checks the keys.
const withoutKeys = (groups: AssumptionGroup[]) => groups.map(({ key: _key, ...g }) => g)

describe('groupAssumptions', () => {
  it('groups notes by the food named before the first colon, in first-seen order', () => {
    const groups = groupAssumptions(
      [
        'soy milk: unsweetened fortified soy milk assumed',
        'pea protein: NOW Sports pea protein label assumed',
        'Soymilk (all flavors), unsweetened: omega-3 uses total 18:3',
        'Servings not given in the recipe; 1 used',
      ],
      lines,
    )
    expect(withoutKeys(groups)).toEqual([
      { food: 'soy milk', fdcId: 175215, source: 'sr_legacy', notes: ['unsweetened fortified soy milk assumed', 'omega-3 uses total 18:3'] },
      { food: 'pea protein powder', fdcId: 2586352, source: 'label', notes: ['NOW Sports pea protein label assumed'] },
      { food: 'General', notes: ['Servings not given in the recipe; 1 used'] },
    ])
  })

  it('puts a line\'s own shortlist note under that line, like "oats" under "organic oats"', () => {
    const oats = food(173904, 'Cereals, oats, regular and quick, not fortified, dry')
    const groups = groupAssumptions(
      ['oats: dry rolled oats assumed', 'Cereals, oats, regular and quick, not fortified, dry: omega-3 uses total 18:3'],
      [{ name: 'organic oats', food: oats, matchAssumptions: ['oats: dry rolled oats assumed'] }, ...lines],
    )
    expect(withoutKeys(groups)).toEqual([
      { food: 'organic oats', fdcId: 173904, source: 'sr_legacy', notes: ['dry rolled oats assumed', 'omega-3 uses total 18:3'] },
    ])
  })

  it('puts a shortlist note under the line that made it when two lines end with the same word', () => {
    const almond = food(174832, 'Beverages, almond milk, unsweetened, shelf stable')
    const dairy = food(171265, 'Milk, reduced fat, fluid, 2% milkfat')
    const groups = groupAssumptions(
      ['almond milk: unsweetened assumed', 'milk: 2% milk assumed'],
      [
        { name: 'almond milk', food: almond, matchAssumptions: ['almond milk: unsweetened assumed'] },
        { name: 'warm milk', food: dairy, matchAssumptions: ['milk: 2% milk assumed'] },
      ],
    )
    expect(groups.map((g) => [g.food, g.notes])).toEqual([
      ['almond milk', ['unsweetened assumed']],
      ['warm milk', ['2% milk assumed']],
    ])
  })

  it('ignores an unticked line that holds the same note as a counted line', () => {
    const dairy = food(171265, 'Milk, reduced fat, fluid, 2% milkfat')
    const groups = groupAssumptions(
      ['milk: 2% milk assumed'],
      [
        { name: 'warm milk', food: dairy, counted: false, matchAssumptions: ['milk: 2% milk assumed'] },
        { name: 'milk', food: dairy, counted: true, matchAssumptions: ['milk: 2% milk assumed'] },
      ],
    )
    expect(groups.map((g) => [g.food, g.notes])).toEqual([['milk', ['2% milk assumed']]])
  })

  it('keeps a note shared by the parts of a split line as its own group, named after the whole line', () => {
    const note = '"mixed blueberries, blackberries and raspberries": split evenly into 3 parts'
    const part = (name: string, fdcId: number) => ({ name, food: food(fdcId, name), counted: true, assumptions: [note] })
    const groups = groupAssumptions([note], [part('blueberries', 1), part('blackberries', 2), part('raspberries', 3)])
    expect(groups.map((g) => [g.food, g.fdcId, g.notes])).toEqual([
      ['mixed blueberries, blackberries and raspberries', undefined, ['split evenly into 3 parts']],
    ])
  })

  it('puts a split line\'s range note with its split note, not under the first part', () => {
    const raw = '1-2 cups strawberries and blueberries'
    const notes = ['strawberries and blueberries: 1 to 2 cup given; used 1.5', '"strawberries and blueberries": split evenly into 2 parts']
    const part = (name: string, fdcId: number) => ({ name, raw, food: food(fdcId, name), counted: true, assumptions: notes })
    const groups = groupAssumptions(notes, [part('strawberries', 1), part('blueberries', 2)])
    expect(groups.map((g) => [g.food, g.fdcId, g.notes])).toEqual([
      ['strawberries and blueberries', undefined, ['1 to 2 cup given; used 1.5', 'split evenly into 2 parts']],
    ])
  })

  it('puts an engine note under a food named exactly as two same-named lines are typed', () => {
    const label = food(2345679, 'PEANUT BUTTER', 'label')
    const usda = food(172470, 'Peanut butter, smooth style, without salt')
    const groups = groupAssumptions(
      ['PEANUT BUTTER: omega-3 uses total 18:3'],
      [
        { name: 'peanut butter', food: usda },
        { name: 'peanut butter', food: label },
      ],
    )
    expect(groups.map((g) => [g.fdcId, g.notes])).toEqual([[2345679, ['omega-3 uses total 18:3']]])
  })

  it('puts a note with no food prefix under the one line that made it, like a brand serving note', () => {
    const bar = food(2000001, 'ACME OAT BAR', 'label')
    const serving = '1 counted as one label serving (40 g)'
    const groups = groupAssumptions(
      [serving, 'Servings not given in the recipe; 1 used'],
      [{ name: 'oat bar', food: bar, counted: true, matchAssumptions: [serving] }],
    )
    expect(groups.map((g) => [g.food, g.notes])).toEqual([
      ['oat bar', [serving]],
      ['General', ['Servings not given in the recipe; 1 used']],
    ])
  })

  it('keeps a note with no food prefix in General when two separate lines made it', () => {
    const note = 'pinch = 0.4 g assumed'
    const groups = groupAssumptions(
      [note],
      [
        { name: 'salt', raw: 'pinch of salt', counted: true, assumptions: [note] },
        { name: 'cinnamon', raw: 'pinch of cinnamon', counted: true, assumptions: [note] },
      ],
    )
    expect(groups.map((g) => [g.food, g.notes])).toEqual([['General', [note]]])
  })

  it('puts a note named after a food under the line with that exact food, not an earlier line whose name it starts with', () => {
    const acme = food(-1000200, 'Acme peanuts', 'estimate')
    const pb = food(172470, 'Peanut butter, smooth style, without salt')
    const groups = groupAssumptions(
      ['Peanut butter, smooth style, without salt: USDA lists no vitamin D; counted as 0'],
      [
        { name: 'peanut', food: acme },
        { name: 'peanut butter', food: pb },
      ],
    )
    expect(groups.map((g) => [g.fdcId, g.notes])).toEqual([[172470, ['lists no vitamin D; counted as 0']]])
  })

  it('keeps a label food apart from an AI estimate typed the same, even when its name has no comma', () => {
    const skyr = food(-1000123, 'Siggis skyr', 'estimate')
    const label = food(2345678, 'YOGURT GREEK PLAIN', 'label')
    const groups = groupAssumptions(
      ['Siggis skyr: the AI estimate gives no fat; counted as 0', 'YOGURT GREEK PLAIN: USDA lists no vitamin D; counted as 0'],
      [
        { name: 'yogurt', food: skyr },
        { name: 'yogurt', food: label },
      ],
    )
    expect(groups.map((g) => [g.fdcId, g.notes])).toEqual([
      [-1000123, ['the AI estimate gives no fat; counted as 0']],
      [2345678, ['lists no vitamin D; counted as 0']],
    ])
  })

  it('does not guess between two lines typed the same: a note with only the typed name gets its own group', () => {
    const skyr = food(-1000123, 'Siggis skyr', 'estimate')
    const greek = food(170894, 'Yogurt, Greek, plain, nonfat')
    const groups = groupAssumptions(
      ['yogurt: Greek yogurt plain nonfat assumed'],
      [
        { name: 'yogurt', food: skyr },
        { name: 'yogurt', food: greek },
      ],
    )
    expect(groups).toEqual([{ key: 'text:yogurt', food: 'yogurt', notes: ['Greek yogurt plain nonfat assumed'] }])
  })

  it('gives every group its own key, even when two lines are typed the same', () => {
    const skyr = food(-1000123, 'Siggis skyr', 'estimate')
    const greek = food(170894, 'Yogurt, Greek, plain, nonfat')
    const groups = groupAssumptions(
      ['Siggis skyr: AI estimate', 'Yogurt, Greek, plain, nonfat: omega-3 uses total 18:3', 'Servings not given in the recipe; 1 used'],
      [
        { name: 'yogurt', food: skyr },
        { name: 'yogurt', food: greek },
      ],
    )
    const keys = groups.map((g) => g.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('keeps a hand-entered food without a USDA link, and unknown names as their own group', () => {
    const groups = groupAssumptions(['My granola: values entered by you from a label', 'zorblax: not counted'], lines)
    expect(withoutKeys(groups)).toEqual([
      { food: 'my granola', fdcId: -1, source: 'manual', notes: ['values entered by you from a label'] },
      { food: 'zorblax', notes: ['not counted'] },
    ])
  })

  it('groups a note that starts with a food name and has no colon, like "X lists no zinc"', () => {
    const groups = groupAssumptions(
      ['PEA PROTEIN 24 G PROTEIN POWDER lists no zinc; counted as 0', 'Soymilk (all flavors), unsweetened gives vitamin A only in IU; counted as 0'],
      lines,
    )
    expect(withoutKeys(groups)).toEqual([
      { food: 'pea protein powder', fdcId: 2586352, source: 'label', notes: ['lists no zinc; counted as 0'] },
      { food: 'soy milk', fdcId: 175215, source: 'sr_legacy', notes: ['gives vitamin A only in IU; counted as 0'] },
    ])
  })

  it('lists a repeated General note once', () => {
    expect(withoutKeys(groupAssumptions(['pinch = 0.4 g assumed', 'pinch = 0.4 g assumed'], lines))).toEqual([{ food: 'General', notes: ['pinch = 0.4 g assumed'] }])
  })

  it('merges one food\'s "lists no" notes into one, in first-seen order without repeats', () => {
    const groups = groupAssumptions(
      [
        'PEA PROTEIN 24 G PROTEIN POWDER: NOW Sports pea protein label assumed',
        'PEA PROTEIN 24 G PROTEIN POWDER: USDA lists no carbohydrates, fat; counted as 0',
        'PEA PROTEIN 24 G PROTEIN POWDER lists no carbohydrates; counted as 0',
        'PEA PROTEIN 24 G PROTEIN POWDER lists no zinc; counted as 0',
        'PEA PROTEIN 24 G PROTEIN POWDER lists no fat; counted as 0',
        'PEA PROTEIN 24 G PROTEIN POWDER: omega-3 uses total 18:3',
      ],
      lines,
    )
    expect(withoutKeys(groups)).toEqual([
      {
        food: 'pea protein powder',
        fdcId: 2586352,
        source: 'label',
        notes: ['NOW Sports pea protein label assumed', 'lists no carbohydrates, fat, zinc; counted as 0', 'omega-3 uses total 18:3'],
      },
    ])
  })

  it('merges an AI estimate\'s missing values into one note that still says they come from the AI estimate', () => {
    const skyr = food(-1000123, 'Siggis skyr', 'estimate')
    const groups = groupAssumptions(
      [
        'Siggis skyr: AI estimate, not from USDA or a label: check the package',
        'Siggis skyr: the AI estimate gives no fat; counted as 0',
        'Siggis skyr lists no zinc; counted as 0',
        'Siggis skyr lists no fat; counted as 0',
      ],
      [{ name: 'skyr', food: skyr }],
    )
    expect(groups[0].notes).toEqual([
      'AI estimate, not from USDA or a label: check the package',
      'the AI estimate gives no fat, zinc; counted as 0',
    ])
  })

  it('says "the AI estimate gives no" for an estimate even when only the engine notes a missing value', () => {
    const skyr = food(-1000123, 'Siggis skyr', 'estimate')
    const groups = groupAssumptions(['Siggis skyr lists no zinc; counted as 0'], [{ name: 'skyr', food: skyr }])
    expect(groups[0].notes).toEqual(['the AI estimate gives no zinc; counted as 0'])
  })

  it('keeps two lines typed the same but matched to different foods apart, each note with its own source', () => {
    const skyr = food(-1000123, 'Siggis skyr', 'estimate')
    const greek = food(170894, 'Yogurt, Greek, plain, nonfat')
    const groups = groupAssumptions(
      ['Siggis skyr: the AI estimate gives no fat; counted as 0', 'Yogurt, Greek, plain, nonfat lists no vitamin D; counted as 0'],
      [
        { name: 'yogurt', food: skyr },
        { name: 'yogurt', food: greek },
      ],
    )
    expect(groups.map((g) => [g.fdcId, g.notes])).toEqual([
      [-1000123, ['the AI estimate gives no fat; counted as 0']],
      [170894, ['lists no vitamin D; counted as 0']],
    ])
  })
})
