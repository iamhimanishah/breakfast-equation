import type { Food, MicroKey, Portion } from '../types.ts'
import verified from './usda-verified.json'

interface VerifiedEntry {
  fdcId: number
  dataType?: string
  desc: string
  brand?: string
  ala18_3?: number | null
  ala_n3?: number | null
  [field: string]: unknown
}

const FIELD_MAP: Record<string, 'kcal' | 'protein' | 'fiber' | MicroKey> = {
  kcal: 'kcal',
  p: 'protein',
  f: 'fiber',
  fe: 'iron',
  ca: 'calcium',
  mg: 'magnesium',
  k: 'potassium',
  d: 'vitaminD',
  b12: 'b12',
  va: 'vitaminA',
  vc: 'vitaminC',
  ve: 'vitaminE',
  zn: 'zinc',
  se: 'selenium',
}

/** USDA measure pages, read Dec 3, 2026. Keys without an entry are weighed in grams. */
const PORTIONS: Record<string, Portion[]> = {
  cocoa: [{ label: 'tbsp', grams: 5.4 }, { label: 'cup', grams: 86 }],
  'ground flax': [{ label: 'tbsp, ground', grams: 7 }],
  'almond butter': [{ label: 'tbsp', grams: 16 }],
  tahini: [{ label: 'tbsp', grams: 15 }],
  'sesame seeds': [{ label: 'tbsp', grams: 9 }, { label: 'cup', grams: 144 }],
  pecans: [{ label: 'cup, chopped', grams: 109 }],
  'pumpkin seeds': [{ label: 'cup', grams: 129 }],
  'fortified soy milk': [{ label: 'cup', grams: 243 }],
  'dairy milk': [{ label: 'cup', grams: 244 }],
  chia: [{ label: 'oz', grams: 28.35 }],
}

export function verifiedFood(key: string): Food {
  const entry = (verified as unknown as Record<string, VerifiedEntry>)[key]
  if (!entry || key.startsWith('_')) throw new Error(`No verified food for key: ${key}`)

  const per100g: Food['per100g'] = {}
  for (const [field, nutrient] of Object.entries(FIELD_MAP)) {
    const value = entry[field]
    if (typeof value === 'number') per100g[nutrient] = value
  }

  const result: Food = {
    fdcId: entry.fdcId,
    name: entry.desc,
    source: entry.dataType === 'Branded' ? 'label' : 'sr_legacy',
    per100g,
    portions: PORTIONS[key] ?? [],
  }
  if (entry.dataType === 'Branded' && entry.brand) result.brand = entry.brand

  if (typeof entry.ala_n3 === 'number') {
    per100g.omega3 = entry.ala_n3
  } else if (typeof entry.ala18_3 === 'number') {
    per100g.omega3 = entry.ala18_3
    result.omega3Basis = 'total'
  }
  if (key === 'fortified soy milk') result.vitaminAInIUOnly = true
  return result
}
