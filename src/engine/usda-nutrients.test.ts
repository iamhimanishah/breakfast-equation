import { describe, expect, it } from 'vitest'
import { NUTRIENT_KEYS } from './types.ts'
import { NBR_TO_KEY, nutrientsFrom } from './usda-nutrients.ts'

describe('NBR_TO_KEY', () => {
  it('maps USDA nutrient numbers to exactly the site\'s nutrients, once each', () => {
    const keys = [...NBR_TO_KEY.values()]
    expect(new Set(keys).size).toBe(keys.length)
    expect([...keys].sort()).toEqual([...NUTRIENT_KEYS].sort())
  })
})

describe('nutrientsFrom', () => {
  it('maps values per 100 g, rounded to 4 decimals', () => {
    expect(nutrientsFrom(new Map([[208, 97], [203, 8.123456]]))).toEqual({ per100g: { kcal: 97, protein: 8.1235 } })
  })

  it('falls back to Atwater energy, flags vitamin A in IU only, stores negative carbs as 0 and marks the omega-3 basis', () => {
    expect(nutrientsFrom(new Map([[957, 120], [318, 500], [205, -0.4], [619, 0.2]]))).toEqual({
      per100g: { kcal: 120, carbs: 0, omega3: 0.2 },
      vitaminAInIUOnly: true,
      carbsFromNegative: -0.4,
      omega3Basis: 'total',
    })
    expect(nutrientsFrom(new Map([[851, 0.1]]))).toEqual({ per100g: { omega3: 0.1 }, omega3Basis: 'n3' })
  })
})
