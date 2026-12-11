import { describe, expect, it } from 'vitest'
import { loadFoods } from '../data/load-foods.ts'
import { canAskAI, lineFlag } from '../components/food-labels.ts'
import { applyIfUnchanged, applyParse, estimateLines, pickFood, pickNotes, withBrandServing } from './ai.ts'
import { draftRecipe, withCounted } from './draft.ts'
import { createMatcher } from './match.ts'
import { parseRecipe } from './parse.ts'
import { slotFor } from './slots.ts'
import type { Food } from './types.ts'

const matcher = createMatcher(await loadFoods())
// A first line with no amount is read as the recipe's title, so every test recipe starts with oats.
const draft = (text: string) => draftRecipe(parseRecipe(`40 g rolled oats\n${text}`), matcher).slice(1)
const reply = (over: Partial<{ amount: number | null; unit: string; food: string; notes: string[]; assumptions: string[] }> = {}) => ({
  amount: 1,
  unit: 'tbsp',
  food: 'lemon juice',
  notes: [],
  assumptions: ['half a lemon gives about 1 tbsp juice'],
  ...over,
})

describe('applyParse', () => {
  it('turns "juice of half a lemon" into a counted line with the matcher\'s food and the AI notes', () => {
    const [line] = draft('juice of half a lemon')
    expect(line.counted).toBe(false)
    const out = applyParse(line, reply(), matcher)
    const expected = matcher.match('lemon juice').food
    expect(out).toMatchObject({ counted: true, amount: 1, unit: 'tbsp', name: 'lemon juice', food: expected })
    expect(out.why).toBeUndefined()
    expect(out.slot).toBe(expected ? slotFor(expected.fdcId) : undefined)
    expect(out.assumptions).toEqual(
      expect.arrayContaining(['AI read "juice of half a lemon" as 1 tbsp lemon juice', 'AI: half a lemon gives about 1 tbsp juice']),
    )
  })

  it('keeps a line uncounted with "No amount given" when the AI gives no amount, and still adds its notes', () => {
    const [line] = draft('splash of oat milk')
    const out = applyParse(line, reply({ amount: null, unit: '', food: 'oat milk', assumptions: ['a splash varies'] }), matcher)
    expect(out).toMatchObject({ counted: false, why: 'No amount given', amount: undefined, name: 'oat milk' })
    expect(out.assumptions).toContain('AI: a splash varies')
  })

  it('leaves a line with no food when the AI\'s words match nothing, which shows as "No match"', () => {
    const [line] = draft('juice of half a lemon')
    const out = applyParse(line, reply({ food: 'zzqx blorpfruit' }), matcher)
    expect(out.food).toBeUndefined()
    expect(lineFlag(out).text).toBe('No match')
  })

  it('keeps the AI\'s notes as notes, marked as from the AI', () => {
    const [line] = draft('juice of half a lemon')
    expect(applyParse(line, reply({ notes: ['lemons vary in size'] }), matcher).assumptions).toContain('AI: lemons vary in size')
  })

  it('replaces earlier AI notes when asked again', () => {
    const [line] = draft('juice of half a lemon')
    const twice = applyParse(applyParse(line, reply(), matcher), reply({ amount: 2 }), matcher)
    expect(twice.assumptions.filter((a) => a.startsWith('AI read'))).toEqual(['AI read "juice of half a lemon" as 2 tbsp lemon juice'])
    expect(twice.assumptions.filter((a) => a.startsWith('AI:'))).toHaveLength(1)
  })
})

const tub: Food = { fdcId: 9000001, name: 'VANILLA GREEK YOGURT', source: 'label', per100g: { kcal: 73 }, portions: [{ label: 'container', grams: 150 }] }

describe('withBrandServing', () => {
  it('turns a count into one label serving, and says so', () => {
    const [line] = draft('1 Chobani vanilla greek yogurt cup')
    const out = withBrandServing({ ...line, food: tub }, tub)
    expect(out.unit).toBe('container')
    expect(out.matchAssumptions).toContain('1 counted as one label serving (150 g)')
  })

  it('says how many servings for a count above 1', () => {
    const [line] = draft('2 Chobani vanilla greek yogurt cups')
    expect(withBrandServing({ ...line, food: tub }, tub).matchAssumptions).toContain('2 counted as 2 label servings (150 g each)')
  })

  it('leaves a count alone when the brand has two serving sizes', () => {
    const [count] = draft('1 Chobani vanilla greek yogurt cup')
    const two: Food = { ...tub, portions: [{ label: 'container', grams: 150 }, { label: 'cup', grams: 245 }] }
    expect(withBrandServing(count, two)).toBe(count)
  })

  it('leaves a line with a unit, or a food with no serving, alone', () => {
    const [withUnit] = draft('150 g greek yogurt')
    expect(withBrandServing(withUnit, tub)).toBe(withUnit)
    const [count] = draft('1 Chobani vanilla greek yogurt cup')
    const noServing: Food = { ...tub, portions: [{ label: 'ml', grams: 1 }] }
    expect(withBrandServing(count, noServing)).toBe(count)
  })
})

describe('pickFood', () => {
  const big: Food = { ...tub, fdcId: 9000007, name: 'BIG TUB', portions: [{ label: 'container', grams: 227 }] }
  const servingOnly: Food = { ...tub, fdcId: 9000008, name: 'SERVING ONLY', portions: [{ label: 'serving', grams: 170 }] }

  it('replaces the serving note and unit when a second brand is picked', () => {
    const [count] = draft('1 Chobani vanilla greek yogurt cup')
    const first = pickFood(count, tub, matcher)
    const second = pickFood(first, big, matcher)
    expect(second.unit).toBe('container')
    expect(second.matchAssumptions).toContain('1 counted as one label serving (227 g)')
    expect([...second.assumptions, ...second.matchAssumptions].join(' ')).not.toContain('150 g')
    const third = pickFood(second, servingOnly, matcher)
    expect(third.unit).toBe('serving')
    expect(third.matchAssumptions).toContain('1 counted as one label serving (170 g)')
  })

  it('gives back the count when a USDA food replaces a brand', () => {
    const [count] = draft('1 Chobani vanilla greek yogurt cup')
    const oats = matcher.match('rolled oats').food!
    const out = pickFood(pickFood(count, tub, matcher), oats, matcher)
    expect(out.unit).toBe('')
    expect([...out.assumptions, ...out.matchAssumptions].join(' ')).not.toContain('label serving')
  })

  it('applies an AI estimate\'s serving to a count, and says it is an estimate', () => {
    const [count] = draft('1 siggis skyr tub')
    const est: Food = { ...tub, fdcId: -1000123, name: 'siggis skyr', source: 'estimate', portions: [{ label: 'tub', grams: 150 }] }
    const out = pickFood(count, est, matcher)
    expect(out.unit).toBe('tub')
    expect(out.matchAssumptions).toContain('1 counted as one AI-estimated serving (150 g)')
    expect(out.matchAssumptions.join(' ')).not.toContain('label serving')
  })

  it('says how many AI-estimated servings for a count above 1', () => {
    const [count] = draft('2 siggis skyr tubs')
    const est: Food = { ...tub, fdcId: -1000123, name: 'siggis skyr', source: 'estimate', portions: [{ label: 'tub', grams: 150 }] }
    expect(pickFood(count, est, matcher).matchAssumptions).toContain('2 counted as 2 AI-estimated servings (150 g each)')
  })

  it('ignores an AI estimate serving named after a weight unit, whose grams would not match', () => {
    const [count] = draft('1 siggis skyr tub')
    for (const label of ['oz', 'g']) {
      const est: Food = { ...tub, fdcId: -1000123, name: 'siggis skyr', source: 'estimate', portions: [{ label, grams: 150 }] }
      const out = pickFood(count, est, matcher)
      expect(out.unit).toBe('')
      expect(out.matchAssumptions.join(' ')).not.toContain('serving (150 g)')
    }
  })

  it('applies an AI estimate serving whose grams have many decimals', () => {
    const [count] = draft('1 siggis skyr tub')
    const est: Food = { ...tub, fdcId: -1000123, name: 'siggis skyr', source: 'estimate', portions: [{ label: 'tub', grams: 113.39809 }] }
    expect(pickFood(count, est, matcher).unit).toBe('tub')
  })

  it('keeps a unit the person chose themselves', () => {
    const [count] = draft('1 Chobani vanilla greek yogurt cup')
    const chosen = { ...pickFood(count, tub, matcher), unit: 'g', labelServing: undefined }
    expect(pickFood(chosen, big, matcher).unit).toBe('g')
  })

  it('keeps a unit Ask AI set after a brand serving, on the next brand pick', () => {
    const [count] = draft('1 Chobani vanilla greek yogurt cup')
    const asked = applyParse(pickFood(count, tub, matcher), reply({ amount: 1, unit: 'cup', food: 'greek yogurt', assumptions: [] }), matcher)
    expect(asked.labelServing).toBeUndefined()
    expect(pickFood(asked, big, matcher).unit).toBe('cup')
  })
})

describe('pickNotes', () => {
  it('says hand-entered values came from a label', () => {
    expect(pickNotes({ ...tub, name: 'my granola', source: 'manual' }, [])).toEqual(['my granola: values entered by you from a label'])
  })

  it('flags an AI estimate and never cites USDA for its missing values', () => {
    const est: Food = { ...tub, name: 'Skyr tub', source: 'estimate' }
    expect(pickNotes(est, ['fat'])).toEqual([
      'Skyr tub: AI estimate, not from USDA or a label: check the package',
      'Skyr tub: the AI estimate gives no fat; counted as 0',
    ])
  })

  it('says a drink\'s label values are per 100 ml', () => {
    expect(pickNotes({ ...tub, name: 'OAT MILK', per100ml: true }, [])).toEqual(['OAT MILK: label values are per 100 ml; counted as 1 ml = 1 g'])
  })

  it('keeps the USDA note for missing values on USDA foods', () => {
    expect(pickNotes(tub, ['carbohydrates', 'fat'])).toEqual(['VANILLA GREEK YOGURT: USDA lists no carbohydrates, fat; counted as 0'])
  })
})

describe('estimateLines', () => {
  it('names the counted lines whose food is an AI estimate', () => {
    const [a, b] = draft('1 cup skyr\n40 g rolled oats')
    const est: Food = { ...tub, name: 'Skyr tub', source: 'estimate' }
    expect(estimateLines([{ ...a, food: est }, b])).toEqual(['skyr'])
    expect(estimateLines([withCounted({ ...a, food: est }, false), b])).toEqual([])
  })
})

describe('canAskAI', () => {
  it('offers Ask AI on a line that needs a look, and on one left out for having no amount', () => {
    const [noAmount, lowMatch, matched] = draft('juice of half a lemon\n1 scoop Optimum Nutrition Gold Standard whey\n50 g blueberries')
    expect(canAskAI(noAmount)).toBe(true)
    expect(canAskAI(lowMatch)).toBe(true)
    expect(canAskAI(matched)).toBe(false)
  })

  it('does not offer it on a line the person unticked or picked', () => {
    const [line] = draft('juice of half a lemon')
    expect(canAskAI(withCounted(line, false))).toBe(false)
    const [oats] = draft('40 g rolled oats')
    expect(canAskAI({ ...oats, match: { ...oats.match, via: 'user' } })).toBe(false)
  })
})

describe('applyIfUnchanged', () => {
  const [a, b] = draft('juice of half a lemon\n50 g blueberries')

  it('applies a reply to the line it was asked for', () => {
    const out = applyIfUnchanged([a, b], a, (l) => ({ ...l, amount: 1 }))
    expect(out[0].amount).toBe(1)
    expect(out[1]).toBe(b)
  })

  it('drops the reply when that line changed while waiting, and keeps every other line as it is now', () => {
    const edited = { ...a, unit: 'tbsp' }
    const otherEdited = { ...b, amount: 80 }
    const now = [edited, otherEdited]
    expect(applyIfUnchanged(now, a, (l) => ({ ...l, amount: 1 }))).toBe(now)
  })

  it('drops the reply when the line is gone (a different recipe)', () => {
    const [other] = draft('100 g strawberries')
    const now = [other]
    expect(applyIfUnchanged(now, a, (l) => ({ ...l, amount: 1 }))).toBe(now)
  })
})

