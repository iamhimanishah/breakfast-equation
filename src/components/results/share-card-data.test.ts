import { describe, expect, it } from 'vitest'
import { loadFoods } from '../../data/load-foods.ts'
import { analyzeRecipe, createMatcher, draftRecipe, moodFor, parseRecipe, toIngredients, venn1, type Food } from '../../engine/index.ts'
import { formatNumber } from '../format.ts'
import { HEADLINE, fitLines, shareCardData } from './share-card-data.ts'

const matcher = createMatcher(await loadFoods())
const lines = draftRecipe(parseRecipe('Cocoa oats\nServes 2\n80 g rolled oats\n1 cup soy milk\n1 tbsp honey'), matcher)
const result = analyzeRecipe(toIngredients(lines), 2)

describe('shareCardData', () => {
  it('shows the per-serving numbers the results screen shows, and its mood', () => {
    const card = shareCardData({ title: 'Cocoa oats', result, lines })
    const per = result.perServing
    const v = venn1(per, result.hits)
    expect(card).toMatchObject({
      title: 'Cocoa oats',
      kcal: formatNumber(per.kcal, 0),
      protein: formatNumber(per.protein, 1),
      fiber: formatNumber(per.fiber, 1),
      microHits: v.microHits,
      mood: moodFor(v.lit),
      headline: HEADLINE[moodFor(v.lit)],
      notices: [],
    })
  })

  it('calls a recipe with no title "My breakfast"', () => {
    expect(shareCardData({ result, lines }).title).toBe('My breakfast')
    expect(shareCardData({ title: '  ', result, lines }).title).toBe('My breakfast')
  })

  it('says when a counted line uses an AI estimate', () => {
    const estimate: Food = { ...lines[0].food!, fdcId: -1000001, name: 'Acme oats', source: 'estimate' }
    const withEstimate = lines.map((l, i) => (i === 0 ? { ...l, food: estimate } : l))
    expect(shareCardData({ result, lines: withEstimate }).notices).toEqual(['Includes an AI estimate'])
  })

  it('says how many lines were left out when the results are incomplete, after the estimate notice', () => {
    const one = { ...result, complete: false, errors: [{ name: 'ginger', message: 'No gram weight' }] }
    expect(shareCardData({ result: one, lines }).notices).toEqual(['1 line left out'])
    const two = { ...one, errors: [...one.errors, { name: 'salt', message: 'No food matched' }] }
    expect(shareCardData({ result: two, lines }).notices).toEqual(['2 lines left out'])
    const estimate: Food = { ...lines[0].food!, fdcId: -1000001, name: 'Acme oats', source: 'estimate' }
    const withEstimate = lines.map((l, i) => (i === 0 ? { ...l, food: estimate } : l))
    expect(shareCardData({ result: one, lines: withEstimate }).notices).toEqual(['Includes an AI estimate', '1 line left out'])
  })

  it('names the file after the title', () => {
    expect(shareCardData({ title: 'Cocoa Berry Oats!', result, lines }).fileName).toBe('breakfast-equation-cocoa-berry-oats.png')
    expect(shareCardData({ result, lines }).fileName).toBe('breakfast-equation.png')
    expect(shareCardData({ title: '🍓🍓', result, lines }).fileName).toBe('breakfast-equation.png')
  })
})

describe('fitLines', () => {
  const measure = (s: string) => [...s].length

  it('keeps short text on one line', () => {
    expect(fitLines('short', measure, 10, 2)).toEqual(['short'])
  })

  it('wraps by words and ends a cut line with an ellipsis', () => {
    expect(fitLines('cocoa berry baked oats with almond butter', measure, 10, 2)).toEqual(['cocoa', 'berry…'])
    expect(fitLines('baked oats with honey', measure, 12, 2)).toEqual(['baked oats', 'with honey'])
  })

  it('cuts a single word that is wider than the line', () => {
    expect(fitLines('supercalifragilistic', measure, 10, 2)).toEqual(['supercali…'])
  })

  it('never splits an emoji', () => {
    const out = fitLines('berries 🍓🍓🍓🍓🍓🍓🍓🍓🍓🍓🍓', measure, 6, 2)
    expect(out.join(' ')).not.toMatch(/\uD83C(?![\uDF00-\uDFFF])/)
    expect(out.every((l) => measure(l) <= 6)).toBe(true)
  })
})
