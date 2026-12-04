import { expect, test } from 'vitest'
import { DEFAULT_TARGETS } from './targets.ts'
import { MICRO_KEYS } from './types.ts'

test('targets are 25% of the women 19 to 50 values from Part 1', () => {
  expect(DEFAULT_TARGETS.iron.amount).toBe(4.5)
  expect(DEFAULT_TARGETS.calcium.amount).toBe(250)
  expect(DEFAULT_TARGETS.magnesium.amount).toBe(77.5)
  expect(DEFAULT_TARGETS.potassium.amount).toBe(650)
  expect(DEFAULT_TARGETS.vitaminD.amount).toBe(3.75)
  expect(DEFAULT_TARGETS.b12.amount).toBe(0.6)
  expect(DEFAULT_TARGETS.omega3.amount).toBe(0.275)
  expect(DEFAULT_TARGETS.vitaminA.amount).toBe(175)
  expect(DEFAULT_TARGETS.vitaminC.amount).toBe(18.75)
  expect(DEFAULT_TARGETS.vitaminE.amount).toBe(3.75)
  expect(DEFAULT_TARGETS.zinc.amount).toBe(2)
  expect(DEFAULT_TARGETS.selenium.amount).toBe(13.75)
})

test('every target cites an NIH ODS fact sheet', () => {
  for (const k of MICRO_KEYS) {
    expect(DEFAULT_TARGETS[k].sourceUrl).toMatch(/^https:\/\/ods\.od\.nih\.gov\/factsheets\//)
  }
})
