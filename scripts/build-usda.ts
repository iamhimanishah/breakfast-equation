import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parse } from 'csv-parse/sync'
import type { Food, NutrientKey, Portion } from '../src/engine/types.ts'

type Row = Record<string, string>

const NBR_TO_KEY: ReadonlyMap<number, NutrientKey> = new Map([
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

const DATA_TYPE: Record<Food['source'], string> = {
  sr_legacy: 'sr_legacy_food',
  foundation: 'foundation_food',
  label: '',
}

function readCsv(dir: string, file: string): Row[] {
  return parse(readFileSync(join(dir, file), 'utf8'), {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    relax_column_count: true,
  }) as Row[]
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4
}

function portionLabel(unit: string, modifier: string): string {
  const u = unit.trim().toLowerCase()
  const m = modifier.trim().toLowerCase()
  const parts = [u === 'undetermined' ? '' : u, m].filter(Boolean)
  return parts.join(', ')
}

function buildFromDir(dir: string, source: 'sr_legacy' | 'foundation'): Food[] {
  const foodRows = readCsv(dir, 'food.csv').filter((r) => r.data_type === DATA_TYPE[source])
  const ids = new Set(foodRows.map((r) => r.fdc_id))

  const nbrById = new Map<string, number>()
  for (const r of readCsv(dir, 'nutrient.csv')) nbrById.set(r.id, Number(r.nutrient_nbr))

  // nutrient number -> value, per food
  const nutrients = new Map<string, Map<number, number>>()
  for (const r of readCsv(dir, 'food_nutrient.csv')) {
    if (!ids.has(r.fdc_id)) continue
    const nbr = nbrById.get(r.nutrient_id)
    const amount = Number(r.amount)
    if (nbr === undefined || r.amount === '' || !Number.isFinite(amount)) continue
    let m = nutrients.get(r.fdc_id)
    if (!m) nutrients.set(r.fdc_id, (m = new Map()))
    m.set(nbr, amount)
  }

  const unitName = new Map<string, string>()
  for (const r of readCsv(dir, 'measure_unit.csv')) unitName.set(r.id, r.name)

  const portionRows = readCsv(dir, 'food_portion.csv')
    .filter((r) => ids.has(r.fdc_id))
    .sort((a, b) => Number(a.seq_num) - Number(b.seq_num) || Number(a.id) - Number(b.id))
  const portions = new Map<string, Portion[]>()
  for (const r of portionRows) {
    const amount = Number(r.amount)
    const gramWeight = Number(r.gram_weight)
    if (!(amount > 0) || !(gramWeight > 0)) continue
    const label = portionLabel(unitName.get(r.measure_unit_id) ?? '', r.modifier ?? '')
    if (!label) continue
    const list = portions.get(r.fdc_id) ?? []
    list.push({ label, grams: round4(gramWeight / amount) })
    portions.set(r.fdc_id, list)
  }

  return foodRows.map((r) => {
    const values = nutrients.get(r.fdc_id) ?? new Map<number, number>()
    const per100g: Food['per100g'] = {}
    for (const [nbr, key] of NBR_TO_KEY) {
      const v = values.get(nbr)
      if (v !== undefined) per100g[key] = round4(v)
    }
    if (per100g.kcal === undefined && values.has(KCAL_FALLBACK_NBR)) {
      per100g.kcal = round4(values.get(KCAL_FALLBACK_NBR)!)
    }
    const food: Food = {
      fdcId: Number(r.fdc_id),
      name: r.description,
      source,
      per100g,
      portions: portions.get(r.fdc_id) ?? [],
    }
    if (per100g.omega3 !== undefined) {
      food.omega3Basis = 'n3'
    } else if (values.has(OMEGA3_TOTAL_NBR)) {
      per100g.omega3 = round4(values.get(OMEGA3_TOTAL_NBR)!)
      food.omega3Basis = 'total'
    }
    return food
  })
}

export function buildFoods(dirs: { srLegacy: string; foundation: string }): Food[] {
  return [...buildFromDir(dirs.srLegacy, 'sr_legacy'), ...buildFromDir(dirs.foundation, 'foundation')].sort(
    (a, b) => a.fdcId - b.fdcId,
  )
}

export function writeFoods(foods: Food[], out: string): void {
  mkdirSync(dirname(resolve(out)), { recursive: true })
  writeFileSync(out, JSON.stringify(foods) + '\n')
}

function main(): void {
  const { values } = parseArgs({
    options: { sr: { type: 'string' }, foundation: { type: 'string' }, out: { type: 'string' } },
  })
  if (!values.sr || !values.foundation || !values.out) {
    console.error('Usage: npm run data:build -- --sr <dir> --foundation <dir> --out <file>')
    process.exit(1)
  }
  for (const d of [values.sr, values.foundation]) {
    if (!existsSync(d)) {
      console.error(`Directory not found: ${d}`)
      process.exit(1)
    }
  }
  const foods = buildFoods({ srLegacy: values.sr, foundation: values.foundation })
  writeFoods(foods, values.out)
  console.log(`Wrote ${foods.length} foods to ${values.out}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main()
