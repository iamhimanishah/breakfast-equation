import { describe, expect, it } from 'vitest'
import { ALIASES } from '../data/aliases.ts'
import { loadFoods } from '../data/load-foods.ts'
import { draftRecipe } from './draft.ts'
import { createMatcher } from './match.ts'
import { parseRecipe } from './parse.ts'
import { slotFor, slotOnPick, slotSummary, typedLine } from './slots.ts'
import { PART2_TEXT } from './__fixtures__/part2-text.ts'

const matcher = createMatcher(await loadFoods())
const draft = (text: string) => draftRecipe(parseRecipe(text), matcher)

describe('slotFor', () => {
  it('reads the slot from the shortlist', () => {
    expect(slotFor(ALIASES['rolled oats'].fdcId)).toBe('base')
    expect(slotFor(ALIASES.chia.fdcId)).toBe('seeds')
    expect(slotFor(ALIASES.almonds.fdcId)).toBe('nut')
    expect(slotFor(ALIASES['soy milk'].fdcId)).toBe('protein')
    expect(slotFor(ALIASES.cocoa.fdcId)).toBe('flavor')
    expect(slotFor(ALIASES.blueberries.fdcId)).toBe('fruit')
    expect(slotFor(ALIASES.salt.fdcId)).toBeUndefined()
    expect(slotFor(-1)).toBeUndefined()
  })
})

describe('slotOnPick', () => {
  it('brings the shortlist slot of a picked food, and no slot for a searched or hand-entered one', () => {
    const oats = matcher.byId(ALIASES['rolled oats'].fdcId)!
    expect(slotOnPick(oats)).toBe('base')
    const searched = matcher.search('beef jerky')[0]
    expect(slotFor(searched.fdcId)).toBeUndefined()
    expect(slotOnPick(searched)).toBeUndefined()
    expect(slotOnPick({ ...oats, fdcId: -1, source: 'manual' })).toBeUndefined()
  })
})

describe('slotSummary', () => {
  it('fills every slot for the Part 2 recipes, counting a split line once', () => {
    const lines = draft(PART2_TEXT[0].text)
    const s = slotSummary(lines)
    expect(s.slots.map((x) => [x.slot, x.picks.length])).toEqual([
      ['flavor', 1],
      ['base', 1],
      ['fruit', 1],
      ['seeds', 1],
      ['nut', 1],
      ['protein', 2],
    ])
    expect(s.slots.find((x) => x.slot === 'fruit')?.picks.map((p) => p.name)).toEqual(['blueberries, blackberries, raspberries'])
    expect(s.slots.every((x) => x.warning === undefined)).toBe(true)
    expect(s.unslotted).toEqual([])
  })

  it('warns about an empty slot and a third fruit', () => {
    const s = slotSummary(draft('40 g rolled oats\n50 g banana\n50 g mango\n50 g blueberries\n1 tbsp chia'))
    expect(s.slots.find((x) => x.slot === 'fruit')?.warning).toBe('3 fruits: Part 1 allows up to two')
    expect(s.slots.find((x) => x.slot === 'nut')?.warning).toBe('Empty: add one for balance')
  })

  it('does not warn about exactly two fruits', () => {
    const s = slotSummary(draft('40 g rolled oats\n50 g banana\n50 g blueberries'))
    expect(s.slots.find((x) => x.slot === 'fruit')?.picks).toHaveLength(2)
    expect(s.slots.find((x) => x.slot === 'fruit')?.warning).toBeUndefined()
  })

  it('lists counted lines with no slot, and leaves uncounted lines out', () => {
    const lines = draft('40 g rolled oats\npinch of salt\n100 g zorblax\nhoney to taste')
    const s = slotSummary(lines)
    expect(s.unslotted.map((l) => l.name)).toEqual(['salt', 'zorblax'])
    expect(s.slots.find((x) => x.slot === 'flavor')?.picks).toEqual([])
  })

  it('uses a slot the person picked', () => {
    const lines = draft('100 g zorblax')
    lines[0].slot = 'fruit'
    expect(slotSummary(lines).slots.find((x) => x.slot === 'fruit')?.picks).toEqual([{ id: typedLine(lines[0]), name: 'zorblax' }])
  })
})
