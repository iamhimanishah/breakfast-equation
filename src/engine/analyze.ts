import { DEFAULT_TARGETS } from './targets.ts'
import type { Target } from './targets.ts'
import { isPolyphenolFood } from './polyphenols.ts'
import { toGrams } from './units.ts'
import { MICRO_KEYS, NUTRIENT_KEYS, NUTRIENT_LABELS } from './types.ts'
import type { Food, MicroKey, NutrientKey } from './types.ts'

export interface Ingredient {
  name: string
  food?: Food
  amount: number
  unit: string
  /** Defaults to true. Uncounted lines add no nutrients but still count toward the polyphenol badge. */
  counted?: boolean
}

export interface LineResult {
  name: string
  /** Where this line's numbers came from, so the results can flag an AI estimate. */
  source: Food['source']
  grams: number
  nutrients: Partial<Record<NutrientKey, number>>
}

export interface RecipeResult {
  totals: Record<NutrientKey, number>
  perServing: Record<NutrientKey, number>
  lines: LineResult[]
  hits: Record<MicroKey, boolean>
  /** Hits out of 12. Counts only lines that converted; check `complete` before showing it as final. */
  points: number
  /** False when any line is in `errors`, so totals and points leave something out. */
  complete: boolean
  polyphenols: boolean
  assumptions: string[]
  errors: { name: string; message: string }[]
}

function zeroed<K extends string>(keys: readonly K[], value: number): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, value])) as Record<K, number>
}

export function analyzeRecipe(
  ingredients: Ingredient[],
  servings: number,
  targets: Record<MicroKey, Target> = DEFAULT_TARGETS,
): RecipeResult {
  if (!(Number.isFinite(servings) && servings > 0)) throw new RangeError('servings must be a positive number')

  const totals = zeroed(NUTRIENT_KEYS, 0)
  const lines: LineResult[] = []
  const assumptions: string[] = []
  const errors: { name: string; message: string }[] = []
  const seen = new Set<string>()
  let polyphenols = false

  const assume = (key: string, text: string) => {
    if (seen.has(key)) return
    seen.add(key)
    assumptions.push(text)
  }

  for (const ing of ingredients) {
    if (isPolyphenolFood(ing.name) || (ing.food && isPolyphenolFood(ing.food.name))) polyphenols = true
    if (ing.counted === false) continue
    if (!ing.food) {
      errors.push({ name: ing.name, message: `No food matched for "${ing.name}"` })
      continue
    }

    if (Number.isNaN(ing.amount)) {
      errors.push({ name: ing.name, message: 'No amount given' })
      continue
    }
    if (!Number.isFinite(ing.amount) || ing.amount < 0) {
      errors.push({ name: ing.name, message: 'Amount must be a non-negative number' })
      continue
    }

    const f = ing.food
    const g = toGrams(f, ing.amount, ing.unit)
    if ('error' in g) {
      errors.push({ name: ing.name, message: g.error })
      continue
    }
    if (g.assumption) assume(`grams:${g.assumption}`, g.assumption)

    const nutrients: Partial<Record<NutrientKey, number>> = {}
    for (const key of NUTRIENT_KEYS) {
      const per100 = f.per100g[key]
      if (per100 === undefined) {
        if (key === 'vitaminA' && f.vitaminAInIUOnly) {
          assume(`iu:${f.fdcId}`, `${f.name} gives vitamin A only in IU; counted as 0`)
        } else {
          assume(`unlisted:${f.fdcId}:${key}`, `${f.name} lists no ${NUTRIENT_LABELS[key]}; counted as 0`)
        }
        continue
      }
      const amount = (per100 * g.grams) / 100
      nutrients[key] = amount
      totals[key] += amount
    }
    if (f.omega3Basis === 'total') assume(`n3:${f.fdcId}`, `${f.name}: omega-3 uses total 18:3`)
    if (f.carbsFromNegative !== undefined) {
      assume(
        `carbs0:${f.fdcId}`,
        `${f.name}: USDA lists carbs as ${f.carbsFromNegative} g per 100 g (a small negative from how USDA calculates carbs); counted as 0`,
      )
    }
    lines.push({ name: ing.name, source: ing.food.source, grams: g.grams, nutrients })
  }

  const perServing = zeroed(NUTRIENT_KEYS, 0)
  for (const key of NUTRIENT_KEYS) perServing[key] = totals[key] / servings

  const hits = Object.fromEntries(MICRO_KEYS.map((k) => [k, perServing[k] >= targets[k].amount])) as Record<MicroKey, boolean>
  const points = MICRO_KEYS.filter((k) => hits[k]).length

  return { totals, perServing, lines, hits, points, complete: errors.length === 0, polyphenols, assumptions, errors }
}
