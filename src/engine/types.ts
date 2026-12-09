export type MicroKey =
  | 'iron'
  | 'calcium'
  | 'magnesium'
  | 'potassium'
  | 'vitaminD'
  | 'b12'
  | 'vitaminA'
  | 'vitaminC'
  | 'vitaminE'
  | 'omega3'
  | 'zinc'
  | 'selenium'

export type NutrientKey = 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber' | MicroKey

export const MICRO_KEYS: readonly MicroKey[] = [
  'iron',
  'calcium',
  'magnesium',
  'potassium',
  'vitaminD',
  'b12',
  'vitaminA',
  'vitaminC',
  'vitaminE',
  'omega3',
  'zinc',
  'selenium',
]

export const NUTRIENT_KEYS: readonly NutrientKey[] = ['kcal', 'protein', 'carbs', 'fat', 'fiber', ...MICRO_KEYS]

export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  kcal: 'calories',
  protein: 'protein',
  carbs: 'carbohydrates',
  fat: 'fat',
  fiber: 'fiber',
  iron: 'iron',
  calcium: 'calcium',
  magnesium: 'magnesium',
  potassium: 'potassium',
  vitaminD: 'vitamin D',
  b12: 'vitamin B12',
  vitaminA: 'vitamin A',
  vitaminC: 'vitamin C',
  vitaminE: 'vitamin E',
  omega3: 'omega-3 (ALA)',
  zinc: 'zinc',
  selenium: 'selenium',
}

/** label is normalized lower case without the amount, for example "tbsp", "cup", "tbsp, ground", "medium". */
export interface Portion {
  label: string
  grams: number
}

export interface Food {
  fdcId: number
  name: string
  /** label: a USDA Branded label entry; manual: values the person typed in from a label; estimate: an AI estimate, flagged everywhere it shows. */
  source: 'sr_legacy' | 'foundation' | 'label' | 'manual' | 'estimate'
  brand?: string
  per100g: Partial<Record<NutrientKey, number>>
  portions: Portion[]
  omega3Basis?: 'n3' | 'total'
  vitaminAInIUOnly?: boolean
  /** USDA Branded gave this drink's values per 100 ml; the site counts them as per 100 g (1 ml = 1 g) and says so. */
  per100ml?: boolean
  /** USDA's carbs by difference were negative (seen in some lean meats and fish); per100g.carbs holds 0 and this keeps USDA's value. */
  carbsFromNegative?: number
}
