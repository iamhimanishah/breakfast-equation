import type { MicroKey } from '../types.ts'

/** Shape of one entry in usda-verified.json. Kept free of JSON imports so Node scripts can use it. */
export interface VerifiedEntry {
  fdcId: number
  dataType?: string
  desc: string
  brand?: string
  ala18_3?: number | null
  ala_n3?: number | null
  [field: string]: unknown
}

export const FIELD_MAP: Record<string, 'kcal' | 'protein' | 'fiber' | MicroKey> = {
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
