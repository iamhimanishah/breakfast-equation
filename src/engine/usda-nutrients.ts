import type { Food, NutrientKey } from './types.ts'

/** USDA FoodData Central nutrient numbers for the site's 17 nutrients. Used by the data build and the Worker. */
export const NBR_TO_KEY: ReadonlyMap<number, NutrientKey> = new Map([
  [208, 'kcal'],
  [203, 'protein'],
  [205, 'carbs'],
  [204, 'fat'],
  [291, 'fiber'],
  [303, 'iron'],
  [301, 'calcium'],
  [304, 'magnesium'],
  [306, 'potassium'],
  [328, 'vitaminD'],
  [418, 'b12'],
  [320, 'vitaminA'],
  [401, 'vitaminC'],
  [323, 'vitaminE'],
  [309, 'zinc'],
  [317, 'selenium'],
  [851, 'omega3'],
])
const KCAL_FALLBACK_NBR = 957
const OMEGA3_TOTAL_NBR = 619
const VITAMIN_A_RAE_NBR = 320
const VITAMIN_A_IU_NBR = 318

const round4 = (n: number): number => Math.round(n * 10000) / 10000

export type FoodNutrients = Pick<Food, 'per100g' | 'vitaminAInIUOnly' | 'carbsFromNegative' | 'omega3Basis'>

/** A food's values from USDA nutrient numbers (per 100 g), with the same rules everywhere USDA data comes in. */
export function nutrientsFrom(values: ReadonlyMap<number, number>): FoodNutrients {
  const per100g: Food['per100g'] = {}
  for (const [nbr, key] of NBR_TO_KEY) {
    const v = values.get(nbr)
    if (v !== undefined) per100g[key] = round4(v)
  }
  if (per100g.kcal === undefined && values.has(KCAL_FALLBACK_NBR)) per100g.kcal = round4(values.get(KCAL_FALLBACK_NBR)!)
  const out: FoodNutrients = { per100g }
  if (!values.has(VITAMIN_A_RAE_NBR) && values.has(VITAMIN_A_IU_NBR)) out.vitaminAInIUOnly = true
  // USDA computes carbs by difference, which dips below 0 for some lean meats
  // and fish. Store 0 and keep USDA's value so the engine can say so (HIM-207).
  if (per100g.carbs !== undefined && per100g.carbs < 0) {
    out.carbsFromNegative = per100g.carbs
    per100g.carbs = 0
  }
  if (per100g.omega3 !== undefined) {
    out.omega3Basis = 'n3'
  } else if (values.has(OMEGA3_TOTAL_NBR)) {
    per100g.omega3 = round4(values.get(OMEGA3_TOTAL_NBR)!)
    out.omega3Basis = 'total'
  }
  return out
}
