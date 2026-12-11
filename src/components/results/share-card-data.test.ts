import { describe, expect, it } from 'vitest'
import { loadFoods } from '../../data/load-foods.ts'
import { analyzeRecipe, createMatcher, draftRecipe, moodFor, parseRecipe, toIngredients, venn1 } from '../../engine/index.ts'
import { HEADLINE, fitLines, shareCardAlt, shareCardData } from './share-card-data.ts'

const matcher = createMatcher(await loadFoods())
const lines = draftRecipe(parseRecipe('Cocoa oats\nServes 2\n80 g rolled oats\n1 cup soy milk\n1 tbsp honey'), matcher)
const result = analyzeRecipe(toIngredients(lines), 2)
const card = (over: { title?: string; hasEstimate?: boolean; result?: typeof result } = {}) =>
  shareCardData({ title: 'Cocoa oats', hasEstimate: false, result, ...over })

describe('shareCardData', () => {
  it('shows the per-serving numbers rounded as the macro cards round them, and the screen\'s mood', () => {
    // Values from the bundled USDA data (SR Legacy oats, soy milk and honey), per serving of 2.
    const v = venn1(result.perServing, result.hits)
    expect(card()).toMatchObject({
      title: 'Cocoa oats',
      kcal: '224',
      protein: '8.8',
      fiber: '4.7',
      microHits: v.microHits,
      mood: moodFor(v.lit),
      headline: HEADLINE[moodFor(v.lit)],
      notices: [],
    })
  })

  it('calls a recipe with no title "My breakfast"', () => {
    expect(card({ title: undefined }).title).toBe('My breakfast')
    expect(card({ title: '  ' }).title).toBe('My breakfast')
  })

  it('says when a counted line uses an AI estimate', () => {
    expect(card({ hasEstimate: true }).notices).toEqual(['Includes an AI estimate'])
  })

  it('says the numbers are incomplete, and how many lines were left out, after the estimate notice', () => {
    const one = { ...result, complete: false, errors: [{ name: 'ginger', message: 'No gram weight' }] }
    expect(card({ result: one }).notices).toEqual(['Incomplete: 1 line left out'])
    const two = { ...one, errors: [...one.errors, { name: 'salt', message: 'No food matched' }] }
    expect(card({ result: two }).notices).toEqual(['Incomplete: 2 lines left out'])
    expect(card({ result: one, hasEstimate: true }).notices).toEqual(['Includes an AI estimate', 'Incomplete: 1 line left out'])
  })

  it('names the file after the title, keeping accented letters and a sensible length', () => {
    expect(card({ title: 'Cocoa Berry Oats!' }).fileName).toBe('breakfast-equation-cocoa-berry-oats.png')
    expect(card({ title: undefined }).fileName).toBe('breakfast-equation.png')
    expect(card({ title: '🍓🍓' }).fileName).toBe('breakfast-equation.png')
    expect(card({ title: 'Müsli mit Beeren' }).fileName).toBe('breakfast-equation-musli-mit-beeren.png')
    const long = card({ title: 'Super cozy cocoa tri berry baked oats with almond butter and a honey drizzle' }).fileName
    expect(long.length).toBeLessThanOrEqual('breakfast-equation-.png'.length + 60)
    expect(long).toMatch(/^breakfast-equation-[a-z0-9]+(?:-[a-z0-9]+)*\.png$/)
  })
})

describe('shareCardAlt', () => {
  it('reads the card in sentences', () => {
    expect(shareCardAlt({ ...card(), headline: 'Okay berry', title: 'Cocoa oats', notices: ['Includes an AI estimate'] })).toBe(
      'Share card: Okay berry. Cocoa oats. Per serving: 224 kcal, 8.8 g protein, 4.7 g fiber, ' +
        `${card().microHits} of 12 micronutrients at target. Includes an AI estimate.`,
    )
  })

  it('does not double the punctuation of a headline or title that already ends a sentence', () => {
    const alt = shareCardAlt({ ...card(), headline: 'Champion berry!', title: 'Berry oats!' })
    expect(alt).toContain('Champion berry! Berry oats! Per serving')
  })

  it('keeps a title that ends in a question mark as it is', () => {
    expect(shareCardAlt({ ...card(), title: 'Oats again?' })).toContain('Oats again? Per serving')
  })
})

describe('fitLines', () => {
  const measure = (s: string) => [...s].length

  it('keeps short text on one line', () => {
    expect(fitLines('short', measure, 10, 2)).toEqual(['short'])
  })

  it('keeps a title that exactly fits on one line', () => {
    expect(fitLines('abcde fghij', measure, 11, 2)).toEqual(['abcde fghij'])
  })

  it('drops the space before the ellipsis', () => {
    expect(fitLines('ab c d', measure, 4, 1)).toEqual(['ab…'])
  })

  it('breaks a very long word quickly', () => {
    let calls = 0
    const counting = (s: string) => {
      calls++
      return [...s].length
    }
    expect(fitLines('x'.repeat(10000), counting, 590, 2)).toEqual(['x'.repeat(590), `${'x'.repeat(589)}…`])
    // A search by halves: about 14 measures per line, not one per character.
    expect(calls).toBeLessThan(200)
  })

  it('wraps by words and ends the last line with an ellipsis when the text runs out of lines', () => {
    expect(fitLines('baked oats with honey', measure, 12, 2)).toEqual(['baked oats', 'with honey'])
    expect(fitLines('aaaaaaaaaa bbbbbbbbbb c', measure, 10, 2)).toEqual(['aaaaaaaaaa', 'bbbbbbbbb…'])
    expect(fitLines('cocoa berry baked oats with almond butter', measure, 10, 2)).toEqual(['cocoa', 'berry…'])
  })

  it('breaks a hyphenated title after a hyphen, so line two is used', () => {
    expect(fitLines('Peanut-butter-banana-overnight-oats with honey', measure, 24, 2)).toEqual([
      'Peanut-butter-banana-',
      'overnight-oats with…',
    ])
  })

  it('breaks a word wider than the line and carries the rest to the next line', () => {
    expect(fitLines('supercalifragilistic', measure, 10, 2)).toEqual(['supercalif', 'ragilistic'])
    expect(fitLines('supercalifragilistic', measure, 10, 1)).toEqual(['supercali…'])
  })

  it('ends with an ellipsis when words are left after the lines run out, even after a broken word', () => {
    // A single character wider than the line fills it alone; the words after it don't fit.
    const wide = (s: string) => [...s].reduce((n, ch) => n + (ch === 'W' ? 12 : 1), 0)
    expect(fitLines('W more words', wide, 10, 1)).toEqual(['…'])
  })

  it('never cuts inside an emoji, flags and joined emoji included', () => {
    expect(fitLines('🇩🇪🇩🇪🇩🇪', measure, 4, 1)).toEqual(['🇩🇪…'])
    // A cook emoji is three code points joined: it is kept whole or dropped whole.
    const chef = '👩‍🍳'
    expect(fitLines(`${chef}${chef}${chef}`, measure, 4, 1)).toEqual([`${chef}…`])
    expect(fitLines(`${chef}${chef}${chef}`, measure, 3, 1)).toEqual(['…'])
  })
})
