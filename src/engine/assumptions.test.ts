import { describe, expect, it } from 'vitest'
import { groupAssumptions } from './assumptions.ts'
import type { Food } from './types.ts'

const food = (fdcId: number, name: string, source: Food['source'] = 'sr_legacy'): Food => ({ fdcId, name, source, per100g: { kcal: 1 }, portions: [] })
const soy = food(175215, 'Soymilk (all flavors), unsweetened')
const lines = [
  { name: 'soy milk', food: soy },
  { name: 'pea protein powder', food: food(2586352, 'PEA PROTEIN 24 G PROTEIN POWDER', 'label') },
  { name: 'my granola', food: food(-1, 'My granola', 'manual') },
]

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
    expect(groups).toEqual([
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
    expect(groups).toEqual([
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

  it('keeps a note shared by the parts of a split line as its own group', () => {
    const note = '"mixed blueberries, blackberries and raspberries": split evenly into 3 parts'
    const part = (name: string, fdcId: number) => ({ name, food: food(fdcId, name), counted: true, assumptions: [note] })
    const groups = groupAssumptions([note], [part('blueberries', 1), part('blackberries', 2), part('raspberries', 3)])
    expect(groups.map((g) => [g.food, g.fdcId, g.notes])).toEqual([
      ['"mixed blueberries, blackberries and raspberries"', undefined, ['split evenly into 3 parts']],
    ])
  })

  it('keeps a hand-entered food without a USDA link, and unknown names as their own group', () => {
    const groups = groupAssumptions(['My granola: values entered by you from a label', 'zorblax: not counted'], lines)
    expect(groups).toEqual([
      { food: 'my granola', fdcId: -1, source: 'manual', notes: ['values entered by you from a label'] },
      { food: 'zorblax', notes: ['not counted'] },
    ])
  })

  it('groups a note that starts with a food name and has no colon, like "X lists no zinc"', () => {
    const groups = groupAssumptions(
      ['PEA PROTEIN 24 G PROTEIN POWDER lists no zinc; counted as 0', 'Soymilk (all flavors), unsweetened gives vitamin A only in IU; counted as 0'],
      lines,
    )
    expect(groups).toEqual([
      { food: 'pea protein powder', fdcId: 2586352, source: 'label', notes: ['lists no zinc; counted as 0'] },
      { food: 'soy milk', fdcId: 175215, source: 'sr_legacy', notes: ['gives vitamin A only in IU; counted as 0'] },
    ])
  })

  it('lists a repeated General note once', () => {
    expect(groupAssumptions(['pinch = 0.4 g assumed', 'pinch = 0.4 g assumed'], lines)).toEqual([{ food: 'General', notes: ['pinch = 0.4 g assumed'] }])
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
    expect(groups).toEqual([
      {
        food: 'pea protein powder',
        fdcId: 2586352,
        source: 'label',
        notes: ['NOW Sports pea protein label assumed', 'lists no carbohydrates, fat, zinc; counted as 0', 'omega-3 uses total 18:3'],
      },
    ])
  })
})
