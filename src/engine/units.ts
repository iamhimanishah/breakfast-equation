import type { Food } from './types.ts'

export type GramsResult = { grams: number; assumption?: string } | { error: string }

const WEIGHT_G: Record<string, number> = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 }

const ML_PER_CUP = 236.588
const VOLUME_ML: Record<string, number> = {
  ml: 1,
  tsp: ML_PER_CUP / 48,
  tbsp: ML_PER_CUP / 16,
  cup: ML_PER_CUP,
  'fl oz': 29.5735,
}

const ALIASES: Record<string, string> = {
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  cups: 'cup',
  milliliter: 'ml',
  milliliters: 'ml',
}

interface Fallback {
  fdcId?: number
  unit: string
  grams: number
  note: string
}

const FALLBACKS: Fallback[] = [
  { fdcId: 170554, unit: 'tbsp', grams: 12, note: 'chia: 1 tbsp = 12 g assumed (no USDA measure)' },
  { unit: 'pinch', grams: 0.4, note: 'pinch = 0.4 g assumed' },
]

function normalizeUnit(unit: string): string {
  const u = unit.trim()
  if (u === 'T') return 'tbsp'
  if (u === 't') return 'tsp'
  if (u === 'mL') return 'ml'
  const lower = u.toLowerCase()
  return Object.hasOwn(ALIASES, lower) ? ALIASES[lower] : lower
}

/** The volume unit a portion label counts as, from its first word ("cup, chopped" is a cup). */
function portionVolumeUnit(label: string): string | undefined {
  const lower = label.toLowerCase()
  if (lower === 'fl oz' || lower.startsWith('fl oz,') || lower.startsWith('fl oz ')) return 'fl oz'
  const first = normalizeUnit(lower.split(/[\s,(]/)[0])
  return Object.hasOwn(VOLUME_ML, first) ? first : undefined
}

const round4 = (n: number): number => Math.round(n * 10000) / 10000

export function toGrams(food: Food, amount: number, unit: string): GramsResult {
  if (!Number.isFinite(amount) || amount < 0) return { error: 'Amount must be a non-negative number' }
  const u = normalizeUnit(unit)

  // 1. weight units
  if (Object.hasOwn(WEIGHT_G, u)) return { grams: round4(amount * WEIGHT_G[u]) }

  // 2. a USDA portion named by the unit
  const portion = food.portions.find((p) => {
    const label = p.label.toLowerCase()
    return label === u || label.startsWith(`${u},`) || label.startsWith(`${u} (`)
  })
  if (portion) return { grams: round4(amount * portion.grams) }

  // 3. volume derived from another volume portion of the same food. From a plain portion ("cup") it is
  //    exact; from a modified one ("cup, chopped") density can differ, so it records an assumption.
  if (Object.hasOwn(VOLUME_ML, u)) {
    const volumePortions = food.portions
      .map((p) => ({ p, vu: portionVolumeUnit(p.label) }))
      .filter((x): x is { p: (typeof food.portions)[number]; vu: string } => x.vu !== undefined)
    const isPlain = (label: string) => !/[,(]/.test(label)
    const source = volumePortions.find((x) => isPlain(x.p.label)) ?? volumePortions[0]
    if (source) {
      const gramsPerMl = source.p.grams / VOLUME_ML[source.vu]
      const grams = round4(amount * VOLUME_ML[u] * gramsPerMl)
      if (isPlain(source.p.label)) return { grams }
      return { grams, assumption: `${food.name}: ${u} derived from the USDA "${source.p.label}" weight` }
    }
  }

  // 4. documented fallbacks
  const fallback = FALLBACKS.find((f) => f.unit === u && (f.fdcId === undefined || f.fdcId === food.fdcId))
  if (fallback) return { grams: round4(amount * fallback.grams), assumption: fallback.note }

  // 5. no guess
  if (u === '') return { error: `Pick a size or unit: USDA has no weight for a count of ${food.name}` }
  return { error: `No gram weight for "${unit}" of ${food.name}` }
}
