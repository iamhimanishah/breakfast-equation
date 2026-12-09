import { describe, expect, it } from 'vitest'
import type { DraftLine } from '../engine/index.ts'
import { lineFlag, sourceUrl } from './food-labels.ts'

const food = { fdcId: 1, name: 'Oats', source: 'sr_legacy' as const, per100g: { kcal: 379 }, portions: [] }
const line = (overrides: Partial<DraftLine>): DraftLine => ({
  id: '0',
  raw: '40 g oats',
  name: 'oats',
  amount: 40,
  unit: 'g',
  notes: [],
  food,
  match: { confidence: 'high', via: 'alias', reason: 'Shortlist', candidates: [food] },
  counted: true,
  assumptions: [],
  matchAssumptions: [],
  ...overrides,
})

describe('lineFlag', () => {
  it('passes a shortlist match', () => expect(lineFlag(line({}))).toEqual({ text: 'Matched', needsLook: false }))
  it('does not flag an unticked line', () => expect(lineFlag(line({ counted: false, amount: undefined }))).toEqual({ text: 'Not counted', needsLook: false }))
  it('flags a ticked line with no amount', () => expect(lineFlag(line({ amount: undefined }))).toEqual({ text: 'Needs an amount', needsLook: true }))
  it('flags a line with no food', () => expect(lineFlag(line({ food: undefined }))).toEqual({ text: 'No match', needsLook: true }))
  it('flags a bad amount and a missing unit differently', () => {
    expect(lineFlag(line({}), 'Amount must be a non-negative number')).toEqual({ text: 'Check the amount', needsLook: true })
    expect(lineFlag(line({}), 'Pick a size or unit: ...')).toEqual({ text: 'Needs a unit', needsLook: true })
  })
  it('flags search matches below high', () => {
    expect(lineFlag(line({ match: { confidence: 'medium', via: 'search', reason: '', candidates: [] } }))).toEqual({ text: 'Check this', needsLook: true })
  })
  it("does not flag the person's own pick", () => {
    expect(lineFlag(line({ match: { confidence: 'high', via: 'user', reason: '', candidates: [] } }))).toEqual({ text: 'Your pick', needsLook: false })
  })
})

describe('sourceUrl', () => {
  it('links USDA foods to their USDA page', () => {
    expect(sourceUrl({ fdcId: 173904, source: 'sr_legacy' })).toBe('https://fdc.nal.usda.gov/food-details/173904/nutrients')
  })

  it('has no USDA link for hand-entered values or an AI estimate', () => {
    expect(sourceUrl({ fdcId: -1, source: 'manual' })).toBeUndefined()
    expect(sourceUrl({ fdcId: -1000123, source: 'estimate' })).toBeUndefined()
  })
})
