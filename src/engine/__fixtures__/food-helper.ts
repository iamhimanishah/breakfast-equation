import type { Food } from '../types.ts'

export function food(partial: Partial<Food> = {}): Food {
  return {
    fdcId: 0,
    name: 'Test food',
    source: 'sr_legacy',
    per100g: {},
    portions: [],
    ...partial,
  }
}
