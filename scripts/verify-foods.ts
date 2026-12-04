import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Food, NutrientKey } from '../src/engine/types.ts'
import { FIELD_MAP, type VerifiedEntry } from '../src/engine/__fixtures__/verified-fields.ts'

export type VerifiedEntries = Record<string, VerifiedEntry | string>

// The verified values were read from USDA food pages, which round for display
// (for example 13.2 where the CSV has 13.15). Allow that rounding and no more.
function closeEnough(built: number, expected: number): boolean {
  return Math.abs(built - expected) <= Math.max(0.051, 0.006 * Math.abs(expected))
}

/**
 * Checks a built foods.json against Duet's verified values. Returns one line per
 * problem; an empty list means the build matches. Label (Branded) entries are
 * skipped because they are not part of the USDA build.
 */
export function verifyFoods(foods: Food[], entries: VerifiedEntries): string[] {
  const byId = new Map(foods.map((f) => [f.fdcId, f]))
  const problems: string[] = []
  for (const [key, entry] of Object.entries(entries)) {
    if (key.startsWith('_') || typeof entry !== 'object' || entry.dataType === 'Branded') continue
    const where = `${key} (${entry.fdcId})`
    const food = byId.get(entry.fdcId)
    if (!food) {
      problems.push(`${where}: not in foods.json`)
      continue
    }
    const checks: [NutrientKey, unknown][] = Object.entries(FIELD_MAP).map(([field, nutrient]) => [nutrient, entry[field]])
    checks.push(['omega3', typeof entry.ala_n3 === 'number' ? entry.ala_n3 : entry.ala18_3])
    for (const [nutrient, expected] of checks) {
      if (typeof expected !== 'number') continue
      const built = food.per100g[nutrient]
      if (typeof built !== 'number') problems.push(`${where}: ${nutrient} is missing, verified ${expected}`)
      else if (!closeEnough(built, expected)) problems.push(`${where}: ${nutrient} is ${built}, verified ${expected}`)
    }
  }
  return problems
}

function main(): void {
  const file = process.argv[2] ?? 'src/data/foods.json'
  const foods = JSON.parse(readFileSync(file, 'utf8')) as Food[]
  const verifiedPath = new URL('../src/engine/__fixtures__/usda-verified.json', import.meta.url)
  const verified = JSON.parse(readFileSync(verifiedPath, 'utf8')) as VerifiedEntries
  const problems = verifyFoods(foods, verified)
  if (problems.length > 0) {
    console.error(`${file} does not match the verified values:\n${problems.map((p) => `- ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log(`${file}: all verified foods match (${foods.length} foods in the file)`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main()
