import type { Food, Portion } from '../../src/engine/types.ts'
import { nutrientsFrom } from '../../src/engine/usda-nutrients.ts'
import type { BrandedReply } from '../../src/engine/worker-types.ts'
import type { Env } from './env.ts'
import { UpstreamError } from './errors.ts'

const GRAM_UNITS = new Set(['g', 'grm'])
const ML_UNITS = new Set(['ml', 'mlt'])
const LEADING_AMOUNT = /^(\d+(?:\.\d+)?|\d+\/\d+)\s+(.+)$/

/** The label serving as a portion: "1 container" becomes "container"; any other amount becomes "serving". */
function servingLabel(household: unknown): string {
  if (typeof household !== 'string') return 'serving'
  const m = LEADING_AMOUNT.exec(household.trim())
  if (!m || Number(m[1]) !== 1) return 'serving'
  const label = m[2].trim().toLowerCase()
  return label && label.length <= 40 ? label : 'serving'
}

/** One USDA Branded search result as a site food, or undefined when it has no energy value or isn't a food. */
export function mapBranded(raw: unknown): Food | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  if (typeof r.fdcId !== 'number' || typeof r.description !== 'string') return undefined
  const values = new Map<number, number>()
  for (const n of Array.isArray(r.foodNutrients) ? r.foodNutrients : []) {
    const nbr = Number((n as Record<string, unknown>)?.nutrientNumber)
    const value = Number((n as Record<string, unknown>)?.value)
    if (Number.isFinite(nbr) && Number.isFinite(value) && value >= 0) values.set(nbr, value)
  }
  const nutrients = nutrientsFrom(values)
  if (nutrients.per100g.kcal === undefined) return undefined

  const unit = typeof r.servingSizeUnit === 'string' ? r.servingSizeUnit.toLowerCase() : ''
  const size = Number(r.servingSize)
  const hasSize = Number.isFinite(size) && size > 0
  const portions: Portion[] = []
  const perMl = ML_UNITS.has(unit)
  if (perMl) portions.push({ label: 'ml', grams: 1 })
  if (hasSize && (perMl || GRAM_UNITS.has(unit))) portions.push({ label: servingLabel(r.householdServingFullText), grams: size })

  const owner = typeof r.brandOwner === 'string' ? r.brandOwner : undefined
  const name = typeof r.brandName === 'string' ? r.brandName : undefined
  const brand = name && owner ? `${name} (${owner})` : (name ?? owner)
  const food: Food = { fdcId: r.fdcId, name: r.description, source: 'label', ...(brand ? { brand } : {}), ...nutrients, portions }
  if (perMl) food.per100ml = true
  return food
}

/** USDA Branded Foods search: up to 8 results, mapped, without duplicates. */
export async function searchBranded(query: string, env: Env, timeoutMs = 8_000): Promise<BrandedReply> {
  let res: Response
  try {
    res = await fetch('https://api.nal.usda.gov/fdc/v1/foods/search', {
      method: 'POST',
      headers: { 'X-Api-Key': env.FDC_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, dataType: ['Branded'], pageSize: 8 }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    throw new UpstreamError(`USDA request failed: ${(e as Error).name}`)
  }
  if (!res.ok) throw new UpstreamError(`USDA answered ${res.status}`)
  let data: { foods?: unknown[] }
  try {
    data = (await res.json()) as { foods?: unknown[] }
  } catch {
    throw new UpstreamError('USDA sent something that is not JSON')
  }
  const seen = new Set<number>()
  const foods: Food[] = []
  for (const raw of data.foods ?? []) {
    const food = mapBranded(raw)
    if (food && !seen.has(food.fdcId)) {
      seen.add(food.fdcId)
      foods.push(food)
    }
  }
  return { foods }
}
