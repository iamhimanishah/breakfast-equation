import { describe, expect, it } from 'vitest'
import { ALIASES } from '../data/aliases.ts'
import { loadFoods } from '../data/load-foods.ts'
import type { Food } from './types.ts'
import { createMatcher, normalize } from './match.ts'

const foods = await loadFoods()
const matcher = createMatcher(foods)

const food = (overrides: Partial<Food> & Pick<Food, 'fdcId' | 'name'>): Food => ({
  source: 'foundation',
  per100g: { kcal: 100, protein: 1, carbs: 1, fat: 1 },
  portions: [],
  ...overrides,
})

describe('normalize', () => {
  it('leaves past-tense words alone', () => {
    expect(normalize('crushed mixed mashed')).toEqual(['crushed', 'mixed', 'mashed'])
  })

  it('lower-cases, drops punctuation and makes plurals singular', () => {
    expect(normalize('Blueberries, raw')).toEqual(['blueberry', 'raw'])
    expect(normalize('Rolled Oats')).toEqual(['rolled', 'oat'])
    expect(normalize('Peaches')).toEqual(['peach'])
    expect(normalize('Mangos')).toEqual(['mango'])
  })

  it('treats soy milk and soymilk, yoghurt and yogurt alike', () => {
    expect(normalize('soy milk')).toEqual(['soymilk'])
    expect(normalize('Soymilk (all flavors)')).toEqual(['soymilk', 'all', 'flavor'])
    expect(normalize('Greek yoghurt')).toEqual(['greek', 'yogurt'])
  })
})

describe('shortlist', () => {
  it('has every alias in the bundled data', () => {
    const ids = new Set(foods.map((f) => f.fdcId))
    const missing = Object.entries(ALIASES).filter(([, a]) => !ids.has(a.fdcId))
    expect(missing).toEqual([])
  })

  it('matches a shortlist word with high confidence', () => {
    const m = matcher.match('rolled oats')
    expect(m).toMatchObject({ confidence: 'high', via: 'alias' })
    expect(m.food?.fdcId).toBe(173904)
  })

  it('finds a shortlist phrase inside a longer name when the extra words only describe it', () => {
    for (const [name, id] of [
      ['sliced almonds', 170567],
      ['unsweetened applesauce', 171695],
      ['Ripe Bananas', 173944],
      ['organic frozen blueberries', 173950],
      ['ground flax', 169414],
    ] as const) {
      const m = matcher.match(name)
      expect(m.food?.fdcId, name).toBe(id)
      expect(m.confidence, name).toBe('high')
    }
  })

  it('prefers the longest shortlist phrase', () => {
    expect(matcher.match('peanut butter').food?.fdcId).toBe(172470)
    expect(matcher.match('almond milk').food?.fdcId).toBe(174832)
  })

  it('does not trust a short phrase inside an unknown food', () => {
    const m = matcher.match('coconut milk')
    expect(m.food?.fdcId).not.toBe(171267)
    expect(m.confidence).not.toBe('high')
  })

  it('does not trust a shortlist food whose assumed form the line contradicts', () => {
    const raw = matcher.match('raw quinoa')
    expect(raw.food?.fdcId).not.toBe(168917)
    const ginger = matcher.match('fresh ginger')
    expect(ginger.food?.fdcId).not.toBe(170926)
    expect(ginger.food?.name).toMatch(/^Ginger root, raw/)
    const figs = matcher.match('fresh figs')
    expect(figs.food?.fdcId).not.toBe(174665)
    expect(figs.confidence).not.toBe('high')
    // A state word on a shortlist food with no assumed form is still fine.
    expect(matcher.match('fresh blueberries')).toMatchObject({ confidence: 'high', food: { fdcId: 171711 } })
  })

  it('still searches a line made only of form words', () => {
    expect(matcher.match('fresh').candidates.length).toBeGreaterThan(0)
  })

  it('says no food name matched when only the form words of a line are found', () => {
    const m = matcher.match('fresh gnger')
    expect(m).toMatchObject({ confidence: 'none', via: 'none', reason: 'No USDA food matches the food name in this line' })
  })

  it('picks a ginger for "fresh ground ginger", not a ground meat, and flags it for a look', () => {
    const m = matcher.match('fresh ground ginger')
    expect(m.food?.name).toMatch(/ginger/i)
    expect(m.confidence).toBe('low')
  })

  it('still trusts a shortlist food when the state word agrees with its assumed form', () => {
    for (const [name, id] of [
      ['ground ginger', 170926],
      ['canned pumpkin', 168450],
      ['dry oats', 173904],
      // Dry grains are raw: "raw oats" and "uncooked oats" mean the dry oats.
      ['raw oats', 173904],
      ['uncooked oats', 173904],
      ['cooked quinoa', 168917],
      ['dried shredded coconut', 170170],
    ] as const) {
      expect(matcher.match(name), name).toMatchObject({ confidence: 'high', food: { fdcId: id } })
    }
  })

  it('checks a state word against the food even when the shortlist entry has no note', () => {
    const puree = matcher.match('fresh pumpkin puree')
    expect(puree.food?.fdcId === 168450 && puree.confidence === 'high').toBe(false)
    // Agreeing forms stay high: "fresh" agrees with a raw food, "ground" with a ground spice.
    expect(matcher.match('fresh spinach')).toMatchObject({ confidence: 'high', food: { fdcId: 168462 } })
    expect(matcher.match('ground cinnamon')).toMatchObject({ confidence: 'high', food: { fdcId: 171320 } })
    expect(matcher.match('frozen blueberries')).toMatchObject({ confidence: 'high', food: { fdcId: 173950 } })
  })

  it('lets words from the shortlist note agree, as before', () => {
    for (const [name, id] of [
      ['homemade granola', 171646],
      ['firm tofu', 172475],
      ['salted butter', 173410],
      ['part skim ricotta', 171248],
      ['nonfat greek yogurt', 170894],
    ] as const) {
      expect(matcher.match(name), name).toMatchObject({ confidence: 'high', food: { fdcId: id } })
    }
  })

  it('treats "ground" as agreeing with USDA spices and with foods that have a ground portion', () => {
    for (const [name, id] of [
      ['ground cardamom', 170919],
      ['ground pumpkin spice', 171332],
      ['ground black pepper', 170931],
      ['ground almonds', 170567],
    ] as const) {
      expect(matcher.match(name), name).toMatchObject({ confidence: 'high', food: { fdcId: id } })
    }
  })

  it('ignores words in brackets inside portion labels', () => {
    // A baked sweet potato portion reads 'medium (2" dia, 5" long, raw)'; that "raw" is not the food's form.
    for (const name of ['raw sweet potato', 'fresh sweet potato']) {
      const m = matcher.match(name)
      expect(m.food?.fdcId, name).not.toBe(168483)
    }
    expect(matcher.match('raw sweet potato')).toMatchObject({ confidence: 'high', food: { fdcId: 168482 } })
  })

  it('maps frozen fruit to the raw record with a note', () => {
    for (const [name, id] of [
      ['frozen mango', 169910],
      ['frozen banana', 173944],
      ['frozen cherries', 171719],
      ['frozen pineapple', 169124],
    ] as const) {
      const m = matcher.match(name)
      expect(m, name).toMatchObject({ confidence: 'high', food: { fdcId: id } })
      expect(m.assumptions.join(' '), name).toMatch(/counted as raw/)
    }
  })

  it('warns about missing core values on a shortlist match too', () => {
    expect(matcher.match('pea protein powder').assumptions).toEqual([
      'pea protein: NOW Sports pea protein label assumed',
      'PEA PROTEIN 24 G PROTEIN POWDER: USDA lists no carbohydrates, fat; counted as 0',
    ])
  })

  it('offers the shortlist food it did not trust', () => {
    expect(matcher.match('coconut milk').candidates.map((f) => f.fdcId)).toContain(171267)
  })

  it('returns the alias note as an assumption', () => {
    expect(matcher.match('quinoa').assumptions).toEqual(['quinoa: cooked quinoa assumed'])
    expect(matcher.match('rolled oats').assumptions).toEqual([])
  })

  it('takes the first of two options and says so', () => {
    const m = matcher.match('soy or dairy milk')
    expect(m.food?.fdcId).toBe(175215)
    expect(m.assumptions).toContain('"soy or dairy milk": used soy milk')
  })
})

describe('search', () => {
  it('puts the plain raw food first', () => {
    expect(matcher.search('bananas')[0].fdcId).toBe(173944)
    expect(matcher.search('blueberries')[0].fdcId).toBe(171711)
    expect(matcher.search('kiwifruit')[0].name).toMatch(/^Kiwifruit, green, raw/)
  })

  it('ranks baby food, candy and brands below plain foods', () => {
    const names = matcher.search('banana', 10).map((f) => f.name)
    const firstBaby = names.findIndex((n) => n.startsWith('Babyfood'))
    expect(firstBaby === -1 || firstBaby > 0).toBe(true)
    expect(matcher.search('oats')[0].name).not.toMatch(/HONEY BUNCHES/)
  })

  it('gives medium confidence when every word is found and the winner is clear', () => {
    const m = matcher.match('green kiwifruit')
    expect(m).toMatchObject({ via: 'search', confidence: 'medium' })
    expect(m.food?.name).toMatch(/^Kiwifruit, green, raw/)
  })

  it('stays medium when the runner-up is a variant of the same food', () => {
    // "Kiwifruit, green, raw" and "Kiwifruit, gold, raw" both fit "kiwifruit"; either is a kiwifruit.
    expect(matcher.match('kiwifruit').confidence).toBe('medium')
  })

  it('gives low confidence when some words are not found', () => {
    expect(matcher.match('blueberries zorblax').confidence).toBe('low')
  })

  it('gives no match when nothing shares a word', () => {
    const m = matcher.match('zorblax')
    expect(m.confidence).toBe('none')
    expect(m.food).toBeUndefined()
  })

  it('lists candidates for the confirm screen', () => {
    expect(matcher.match('kiwifruit').candidates.length).toBeGreaterThan(1)
  })
})

describe('brand penalty', () => {
  it('ranks an upper-case brand name below a plain food', () => {
    const m = createMatcher([
      food({ fdcId: 1, name: 'Oats, rolled, QUAKER' }),
      food({ fdcId: 2, name: 'Oats, rolled, plain' }),
    ])
    expect(m.search('rolled oats')[0].fdcId).toBe(2)
  })
})

describe('data clean-up', () => {
  it('hides foods with no values', () => {
    const m = createMatcher([food({ fdcId: 1, name: 'Spaghetti, whole grain', per100g: {} })])
    expect(m.search('spaghetti')).toEqual([])
    expect(m.byId(1)).toBeUndefined()
  })

  it('keeps one food per duplicate name, the one with more values', () => {
    const thin = food({ fdcId: 1, name: 'Oats, whole grain', per100g: { kcal: 380 } })
    const full = food({ fdcId: 2, name: 'Oats, whole grain', per100g: { kcal: 380, protein: 13, carbs: 67 } })
    const m = createMatcher([thin, full])
    expect(m.search('oats').map((f) => f.fdcId)).toEqual([2])
  })

  it('ranks foods missing kcal, protein or carbs below complete ones and says so', () => {
    const missing = food({ fdcId: 1, name: 'Beans, black, dry', per100g: { protein: 21 } })
    const full = food({ fdcId: 2, name: 'Beans, black, mature seeds, dry' })
    const m = createMatcher([missing, full])
    expect(m.search('black beans')[0].fdcId).toBe(2)
    expect(m.missingCore(missing)).toEqual(['calories', 'carbohydrates', 'fat'])
  })
})
