# M2: Nutrition Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A framework-free TypeScript engine that turns structured recipe ingredients into per-serving nutrition, a 12-point micronutrient score and a polyphenol badge, proven against the 10 Part 2 recipes, plus the script that builds the bundled USDA food file.

**Architecture:** Pure functions in `src/engine/` (types, targets, units, polyphenols, analyze). Test fixtures build `Food` objects from Duet's `usda-verified.json` so the math is tested without the CSV build. A dev-only script turns USDA CSVs into `src/data/foods.json`, which the app loads lazily.

**Tech Stack:** TypeScript, Vitest (dev), tsx and csv-parse (dev, script only), React app untouched except the lazy loader.

**Spec:** `docs/superpowers/specs/2026-12-03-m2-nutrition-engine-design.md`

**Linear:** HIM-194. Branch: `m2-nutrition-engine` (stacked on `chore/agent-skills-setup`).

## Global Constraints

- No new runtime dependencies. Vitest, tsx and csv-parse are devDependencies.
- `src/engine/` imports nothing from React or the DOM.
- Nutrients per 100 g: energy (kcal), protein, carbohydrate, fat, fiber, and 12 scored micronutrients: iron, calcium, magnesium, potassium, vitamin D, B12, vitamin A (mcg RAE), vitamin C, vitamin E, omega-3 (ALA), zinc, selenium.
- Vitamin A counts only in mcg RAE; IU is never converted.
- A nutrient a source doesn't list counts as 0 and adds an assumption. Never NaN, never silent.
- Polyphenols are a separate boolean, never part of the 12 points.
- Every food carries an `fdcId`; label foods also carry `brand`.
- Size budget: `foods.json` at most 1 MB gzipped, loaded with a dynamic import.
- No em dashes anywhere, including code comments, test names and commit messages.
- Before the PR: `npm run build`, `npx oxlint`, `npm test`.

## Review Focus

1. `servings` of 0, negative or not a number: `analyzeRecipe` throws `RangeError("servings must be a positive number")`, never returns Infinity or NaN. (Task 4)
2. A line whose unit the food can't convert (for example "1 banana" for a food with no piece portion): that line lands in `errors`, every other line is still computed. (Task 4)
3. A food missing a nutrient: totals stay numbers, and exactly one assumption names the food and nutrient. (Task 4)
4. Polyphenol names: "Pineapple" must not match "apple"; "Apple" and "apples" must; matching ignores case. (Task 3)
5. A Foundation food with no Energy (kcal) row: the build script falls back to the Atwater general factor energy (nutrient number 957) and the food keeps a kcal value. (Task 6)

---

## File Structure

| File | Responsibility |
|------|----------------|
| `src/engine/types.ts` | `NutrientKey`, `MicroKey`, `Food`, `Portion`, `Ingredient`, `RecipeResult` types and the key lists |
| `src/engine/targets.ts` | Per-breakfast targets (25% of women 19 to 50), each with its source URL |
| `src/engine/units.ts` | Amount and unit to grams, with fallbacks and assumptions |
| `src/engine/polyphenols.ts` | Is this ingredient a polyphenol food |
| `src/engine/analyze.ts` | `analyzeRecipe`: totals, per serving, per line, hits, points, badge, assumptions, errors |
| `src/engine/__fixtures__/usda-verified.json` | Duet's verified values (already committed) |
| `src/engine/__fixtures__/foods.ts` | Builds `Food` objects from the verified file plus USDA measure weights |
| `src/engine/__fixtures__/part2-recipes.ts` | The 10 recipes and their expected values |
| `src/data/label-foods.json` | NOW Sports pea protein and Silk soy yogurt |
| `src/data/foods.json` | Generated USDA foods (Task 7) |
| `src/data/load-foods.ts` | Lazy loader merging both data files |
| `scripts/build-usda.ts` | CSV folders to `foods.json` |
| `scripts/__fixtures__/` | Tiny CSV samples for the script's tests |

---

### Task 1: Types, targets, Vitest and CI

**Files:**
- Create: `src/engine/types.ts`, `src/engine/targets.ts`, `src/engine/targets.test.ts`, `vitest.config.ts`
- Modify: `package.json` (add `vitest` devDependency and `"test": "vitest run"`), `.github/workflows/deploy.yml` (run `npm test` before `npm run build`), create `.github/workflows/pr.yml` (on `pull_request`: `npm ci`, `npm run build`, `npx oxlint`, `npm test`)

**Interfaces:**
- Produces:
  - `type MicroKey = 'iron'|'calcium'|'magnesium'|'potassium'|'vitaminD'|'b12'|'vitaminA'|'vitaminC'|'vitaminE'|'omega3'|'zinc'|'selenium'`
  - `type NutrientKey = 'kcal'|'protein'|'carbs'|'fat'|'fiber'|MicroKey`
  - `const MICRO_KEYS: readonly MicroKey[]` (the 12, in the order above), `const NUTRIENT_KEYS: readonly NutrientKey[]`
  - `interface Portion { label: string; grams: number }` where `label` is normalized lower case without the amount, for example `"tbsp"`, `"cup"`, `"tbsp, ground"`, `"medium"`
  - `interface Food { fdcId: number; name: string; source: 'sr_legacy'|'foundation'|'label'; brand?: string; per100g: Partial<Record<NutrientKey, number>>; portions: Portion[]; omega3Basis?: 'n3'|'total'; vitaminAInIUOnly?: boolean }`
  - `const NUTRIENT_LABELS: Record<NutrientKey, string>` (display names for messages, for example `b12: 'vitamin B12'`, `omega3: 'omega-3 (ALA)'`, `kcal: 'calories'`)
  - `interface Target { amount: number; unit: string; sourceUrl: string }`, `const DEFAULT_TARGETS: Record<MicroKey, Target>`

- [ ] **Step 1: Write the failing test** `src/engine/targets.test.ts`

```ts
test('targets are 25% of the women 19 to 50 values from Part 1', () => {
  expect(DEFAULT_TARGETS.iron.amount).toBe(4.5)
  expect(DEFAULT_TARGETS.calcium.amount).toBe(250)
  expect(DEFAULT_TARGETS.magnesium.amount).toBe(77.5)
  expect(DEFAULT_TARGETS.potassium.amount).toBe(650)
  expect(DEFAULT_TARGETS.vitaminD.amount).toBe(3.75)
  expect(DEFAULT_TARGETS.b12.amount).toBe(0.6)
  expect(DEFAULT_TARGETS.omega3.amount).toBe(0.275)
  expect(DEFAULT_TARGETS.vitaminA.amount).toBe(175)
  expect(DEFAULT_TARGETS.vitaminC.amount).toBe(18.75)
  expect(DEFAULT_TARGETS.vitaminE.amount).toBe(3.75)
  expect(DEFAULT_TARGETS.zinc.amount).toBe(2)
  expect(DEFAULT_TARGETS.selenium.amount).toBe(13.75)
})
test('every target cites an NIH ODS fact sheet', () => {
  for (const k of MICRO_KEYS) expect(DEFAULT_TARGETS[k].sourceUrl).toMatch(/^https:\/\/ods\.od\.nih\.gov\/factsheets\//)
})
```

- [ ] **Step 2: Run `npx vitest run src/engine/targets.test.ts`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement `types.ts` and `targets.ts`.** Source URLs are the fact sheets linked in Part 1 (Iron, Calcium, Magnesium, Potassium, VitaminD, VitaminB12, Omega3FattyAcids-Consumer, VitaminA, VitaminC, VitaminE, Zinc, Selenium, each `...-HealthProfessional/` except omega-3). Add the `test` script, the config and both workflows.
- [ ] **Step 4: Run `npm test && npm run build && npx oxlint`.** Expected: 2 tests pass, build and lint pass.
- [ ] **Step 5: Commit** `feat(engine): nutrient types, targets, Vitest and PR checks`

### Task 2: Unit conversion

**Files:** Create `src/engine/units.ts`, `src/engine/units.test.ts`

**Interfaces:**
- Consumes: `Food`, `Portion` (Task 1)
- Produces: `type GramsResult = { grams: number; assumption?: string } | { error: string }` and `function toGrams(food: Food, amount: number, unit: string): GramsResult`

Order of rules: (1) weight units g, kg, oz (28.3495), lb (453.592); (2) a portion whose label equals the unit or starts with `unit + ","` (first match); (3) volume derived from another volume portion of the same food, using the portion label's first word as its unit, so `"cup, chopped"` counts as a cup (cup = 16 tbsp = 48 tsp = 236.588 ml; 1 fl oz = 29.5735 ml); prefer a plain portion over one with a modifier; no assumption since it is USDA-derived; (4) `FALLBACKS` table, which adds its note as the assumption; (5) otherwise `{ error: "No gram weight for \"<unit>\" of <food name>" }`. Unit aliases: `tablespoon(s)` and `T` to tbsp, `teaspoon(s)` and `t` to tsp, `cups` to cup, `milliliter(s)` and `mL` to ml. `FALLBACKS` starts with `{ fdcId: 170554, unit: 'tbsp', grams: 12, note: 'chia: 1 tbsp = 12 g assumed (no USDA measure)' }` and a generic `{ unit: 'pinch', grams: 0.4, note: 'pinch = 0.4 g assumed' }` (`fdcId` optional: absent means any food).

- [ ] **Step 1: Write the failing tests**

```ts
const cocoa = food({ fdcId: 169593, portions: [{ label: 'cup', grams: 86 }, { label: 'tbsp', grams: 5.4 }] })
const flax = food({ fdcId: 169414, portions: [{ label: 'tbsp, whole', grams: 10.3 }, { label: 'tbsp, ground', grams: 7 }] })
const chia = food({ fdcId: 170554, portions: [{ label: 'oz', grams: 28.35 }] })
const soy = food({ fdcId: 175215, portions: [{ label: 'cup', grams: 243 }] })
test('grams pass through', () => expect(toGrams(cocoa, 40, 'g')).toEqual({ grams: 40 }))
test('USDA portion', () => expect(toGrams(cocoa, 1, 'tbsp')).toEqual({ grams: 5.4 }))
test('portion with a modifier', () => expect(toGrams(flax, 1, 'tbsp, ground')).toEqual({ grams: 7 }))
test('ml from the cup weight', () => expect((toGrams(soy, 90, 'ml') as { grams: number }).grams).toBeCloseTo(92.44, 2))
test('chia tbsp uses the documented fallback', () => expect(toGrams(chia, 1, 'tbsp')).toEqual({ grams: 12, assumption: 'chia: 1 tbsp = 12 g assumed (no USDA measure)' }))
test('aliases', () => expect(toGrams(cocoa, 2, 'tablespoons')).toEqual({ grams: 10.8 }))
test('tbsp from a cup portion with a modifier', () => expect((toGrams(food({ fdcId: 170182, portions: [{ label: 'cup, chopped', grams: 109 }, { label: 'oz (19 halves)', grams: 28.35 }] }), 1, 'tbsp') as { grams: number }).grams).toBeCloseTo(6.8125, 4))
test('unknown unit is an error, not a guess', () => expect(toGrams(soy, 1, 'banana')).toEqual({ error: 'No gram weight for "banana" of Soymilk' }))
```

(`food()` is a local helper filling the other `Food` fields; give `soy` the name `Soymilk`.)

- [ ] **Step 2: Run `npx vitest run src/engine/units.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `toGrams`.** Round grams to 4 decimals to keep `toEqual` stable.
- [ ] **Step 4: Run it again.** Expected: 8 pass.
- [ ] **Step 5: Commit** `feat(engine): unit conversion with USDA portions and documented fallbacks`

### Task 3: Polyphenol foods

**Files:** Create `src/engine/polyphenols.ts`, `src/engine/polyphenols.test.ts`

**Interfaces:** Produces `function isPolyphenolFood(name: string): boolean`

The list is the article's: berries (blueberry, blackberry, raspberry, strawberry, cranberry, or the word "berries"), cocoa, apple, coffee or espresso, cardamom, cinnamon, pumpkin spice or pumpkin pie spice, chai. Match whole words, any case, singular or plural.

- [ ] **Step 1: Write the failing tests**

```ts
test.each(['Blueberries, raw', 'Cocoa, dry powder, unsweetened', 'Apples, raw, with skin', 'apple', 'Espresso', 'cardamom', 'Pumpkin spice', 'Chai spice', 'Mixed blueberries, blackberries and raspberries'])('%s is a polyphenol food', n => expect(isPolyphenolFood(n)).toBe(true))
test.each(['Pineapple, raw, all varieties', 'Orange zest', 'Mangos, raw', 'Pumpkin, canned', 'Maple syrup', 'Honey'])('%s is not', n => expect(isPolyphenolFood(n)).toBe(false))
```

- [ ] **Step 2: Run, expect FAIL. Step 3: Implement with one regex. Step 4: Run, expect 15 pass.**
- [ ] **Step 5: Commit** `feat(engine): polyphenol food matcher (unscored badge, HIM-192)`

### Task 4: `analyzeRecipe`

**Files:** Create `src/engine/analyze.ts`, `src/engine/analyze.test.ts`, `src/engine/index.ts` (re-exports the public API)

**Interfaces:**
- Consumes: Tasks 1 to 3
- Produces:
  - `interface Ingredient { name: string; food?: Food; amount: number; unit: string; counted?: boolean }` (`counted` defaults to true; uncounted lines need no `food`, add no nutrients, but still count toward the polyphenol badge)
  - `interface LineResult { name: string; grams: number; nutrients: Partial<Record<NutrientKey, number>> }`
  - `interface RecipeResult { totals: Record<NutrientKey, number>; perServing: Record<NutrientKey, number>; lines: LineResult[]; hits: Record<MicroKey, boolean>; points: number; polyphenols: boolean; assumptions: string[]; errors: { name: string; message: string }[] }`
  - `function analyzeRecipe(ingredients: Ingredient[], servings: number, targets?: Record<MicroKey, Target>): RecipeResult`

Rules: `hits` compare `perServing` to targets with `>=`; `points` = number of hits (0 to 12); the polyphenol badge checks each line's `name` and its `food.name`. Assumptions, each added once per food and nutrient: unlisted nutrient (`"<food name> lists no <nutrient label>; counted as 0"`), `vitaminAInIUOnly` (`"<food name> gives vitamin A only in IU; counted as 0"`), `omega3Basis: 'total'` (`"<food name>: omega-3 uses total 18:3"`), and any assumption from `toGrams`.

- [ ] **Step 1: Write the failing tests**

```ts
test('totals, per serving and lines', () => {
  const r = analyzeRecipe([{ name: 'oats', food: oats, amount: 100, unit: 'g' }], 2)
  expect(r.totals.protein).toBeCloseTo(13.2); expect(r.perServing.protein).toBeCloseTo(6.6)
  expect(r.lines[0]).toMatchObject({ name: 'oats', grams: 100 })
})
test('an unlisted nutrient counts as 0 with one assumption', () => {
  const r = analyzeRecipe([{ name: 'pea', food: peaProtein, amount: 30, unit: 'g' }, { name: 'pea again', food: peaProtein, amount: 10, unit: 'g' }], 1)
  expect(Number.isNaN(r.totals.b12)).toBe(false)
  expect(r.assumptions.filter(a => a.includes('lists no vitamin B12'))).toHaveLength(1)
})
test('bad line goes to errors, the rest is computed', () => {
  const r = analyzeRecipe([{ name: 'oats', food: oats, amount: 40, unit: 'g' }, { name: '1 soy', food: soy, amount: 1, unit: 'banana' }], 1)
  expect(r.errors).toEqual([{ name: '1 soy', message: 'No gram weight for "banana" of Soymilk' }])
  expect(r.totals.protein).toBeCloseTo(5.28)
})
test.each([0, -1, Number.NaN])('servings %s throws', s => expect(() => analyzeRecipe([], s)).toThrow(new RangeError('servings must be a positive number')))
test('uncounted flavoring still lights the badge and adds nothing', () => {
  const r = analyzeRecipe([{ name: 'oats', food: oats, amount: 40, unit: 'g' }, { name: 'cardamom', amount: 0.25, unit: 'tsp', counted: false }], 1)
  expect(r.polyphenols).toBe(true); expect(r.totals.protein).toBeCloseTo(5.28); expect(r.errors).toEqual([])
})
```

(Build `oats`, `peaProtein` and `soy` inline in the test file with the `food()` helper from Task 2's test: `oats` with `per100g: { protein: 13.2 }`; `peaProtein` named `Pea protein` with `per100g: { protein: 72.7 }` and no `b12`; `soy` named `Soymilk` with a `cup` portion of 243 g.)

- [ ] **Step 2: Run, expect FAIL. Step 3: Implement. Step 4: Run, expect all pass.**
- [ ] **Step 5: Commit** `feat(engine): analyzeRecipe with per-serving hits, badge and assumptions`

### Task 5: Fixture foods, label foods and the Part 2 proof

**Files:** Create `src/engine/__fixtures__/foods.ts`, `src/engine/__fixtures__/part2-recipes.ts`, `src/engine/part2.test.ts`, `src/data/label-foods.json`

**Interfaces:**
- Produces: `function verifiedFood(key: string): Food` (from `usda-verified.json`), `const PART2: { n: number; name: string; ingredients: Ingredient[]; expected: { protein: number; fiber: number; points: number; polyphenols: boolean } }[]`

Mapping from the verified file: `p` protein, `f` fiber, `kcal`, `fe` iron, `ca` calcium, `mg` magnesium, `k` potassium, `d` vitaminD, `b12`, `va` vitaminA, `vc` vitaminC, `ve` vitaminE, `zn` zinc, `se` selenium; `omega3` = `ala_n3` if present, else `ala18_3` with `omega3Basis: 'total'`; `null` or absent means left out of `per100g`; the soy milk entry gets `vitaminAInIUOnly: true` (its `_note_va`). Portions are the USDA measure pages read Dec 3: cocoa tbsp 5.4 and cup 86; flaxseed tbsp ground 7; almond butter tbsp 16; tahini tbsp 15; sesame tbsp 9 and cup 144; pecans cup chopped 109; pumpkin seeds cup 129; soy milk cup 243; 2% milk cup 244; chia oz 28.35 only. `label-foods.json` holds the pea protein and soy yogurt entries in `Food` shape with `source: 'label'` and `brand`.

Recipes (one serving, counted rows only; flavorings as `counted: false` lines so the badge works):

| # | Counted ingredients | Uncounted |
|---|---|---|
| 1 | cocoa 1 tbsp, rolled oats 40 g, blueberries / blackberries / raspberries 33.333 g each, flaxseed 1 tbsp ground, almonds 15 g, pea protein 15 g, soy milk 90 ml | |
| 2 | rolled oats 40 g, strawberries 100 g, chia 1 tbsp, almonds 15 g, pea protein 15 g, soy milk 90 ml | vanilla |
| 3 | quinoa 150 g, blackberries 100 g, chia 1 tbsp, almond butter 1 tbsp, pea protein 30 g | honey |
| 4 | rolled oats 50 g, dates 30 g, hemp hearts 15 g, pecans 1 tbsp (from cup chopped), Greek yogurt 150 g | pumpkin spice |
| 5 | rolled oats 50 g, dates 30 g, flaxseed 1 tbsp ground, tahini 1 tbsp, Greek yogurt 150 g | chai spice |
| 6 | rolled oats 40 g, mango 100 g, hemp hearts 15 g, tahini 1 tbsp, Greek yogurt 150 g | cardamom |
| 7 | rolled oats 40 g, banana 100 g, pumpkin seeds 1 tbsp, walnuts 15 g, soy milk 1 cup | espresso |
| 8 | quinoa 150 g, mango 100 g, sesame seeds 1 tbsp, pistachios 15 g, 2% milk 1 cup | orange zest |
| 9 | rolled oats 40 g, blueberries 100 g, pumpkin seeds 1 tbsp, pistachios 15 g, soy milk 1 cup | maple syrup |
| 10 | cocoa 1 tbsp, rolled oats 40 g, banana 100 g, sesame seeds 1 tbsp, walnuts 15 g, soy milk 1 cup | |

- [ ] **Step 1: Write the failing test** `src/engine/part2.test.ts`

```ts
const EXPECTED = [
  [1, 25.5, 15.0, 10, true], [2, 24.7, 12.5, 10, true], [3, 35.1, 15.3, 8, true], [4, 27.8, 8.3, 7, true], [5, 26.3, 10.4, 8, true],
  [6, 28.7, 7.6, 10, true], [7, 18.0, 9.3, 8, true], [8, 20.1, 8.5, 9, false], [9, 18.4, 9.7, 6, true], [10, 18.3, 11.9, 9, true],
] as const
test.each(EXPECTED)('Part 2 recipe #%i', (n, protein, fiber, points, polyphenols) => {
  const r = analyzeRecipe(PART2[n - 1].ingredients, 1)
  expect(r.errors).toEqual([])
  expect(Math.abs(r.perServing.protein - protein)).toBeLessThanOrEqual(0.2)
  expect(Math.abs(r.perServing.fiber - fiber)).toBeLessThanOrEqual(0.2)
  expect(r.points + (r.polyphenols ? 1 : 0)).toBe(points)
  expect(r.polyphenols).toBe(polyphenols)
})
test('#2 and #3 record the chia assumption', () => {
  expect(analyzeRecipe(PART2[1].ingredients, 1).assumptions).toContain('chia: 1 tbsp = 12 g assumed (no USDA measure)')
})
test('baked oats with dairy milk score 9', () => {
  const dairy = PART2[0].ingredients.map(i => i.name === 'soy milk' ? { ...i, name: '2% milk', food: verifiedFood('dairy milk') } : i)
  const r = analyzeRecipe(dairy, 1); expect(r.points + 1).toBe(9)
})
```

Note: the expected `points` column already includes the badge, matching the spec table.

- [ ] **Step 2: Run, expect FAIL. Step 3: Build `foods.ts`, `part2-recipes.ts`, `label-foods.json`. Step 4: Run, expect 12 pass.** If a recipe misses, find the cause (portion, mapping, rule) and fix it; never widen the 0.2 g tolerance.
- [ ] **Step 5: Commit** `test(engine): prove the engine against the 10 Part 2 recipes`

### Task 6: USDA build script

**Files:** Create `scripts/build-usda.ts`, `scripts/build-usda.test.ts`, `scripts/__fixtures__/sr/` and `scripts/__fixtures__/foundation/` (each with `food.csv`, `nutrient.csv`, `food_nutrient.csv`, `food_portion.csv`, `measure_unit.csv`, 2 or 3 foods, columns as in the real downloads). Modify `package.json` (devDependencies `tsx`, `csv-parse`; script `"data:build": "tsx scripts/build-usda.ts"`).

**Interfaces:**
- Produces: `function buildFoods(dirs: { srLegacy: string; foundation: string }): Food[]` and a CLI: `npm run data:build -- --sr <dir> --foundation <dir> --out src/data/foods.json`

Map by `nutrient.csv` `nutrient_nbr`: 208 kcal, 203 protein, 205 carbs, 204 fat, 291 fiber, 303 iron, 301 calcium, 304 magnesium, 306 potassium, 328 vitaminD, 418 b12, 320 vitaminA, 401 vitaminC, 323 vitaminE, 309 zinc, 317 selenium, 851 omega3 (n3), else 619 with `omega3Basis: 'total'`; 957 kcal when 208 is absent. Portion label: the measure unit name unless it is `undetermined`, then the modifier, joined `"<unit>, <modifier>"` when both exist, lower case; grams = `gram_weight / amount`. Output sorted by `fdcId`; nutrient values rounded to 4 decimals; JSON written with 0 indentation.

- [ ] **Step 1: Write the failing tests:** an SR food gets the right `per100g` and portions; a nutrient absent in the CSV is absent in `per100g`; a Foundation food with only nutrient 957 has `kcal`; `omega3Basis: 'total'` when only 619 exists; two runs give byte-identical JSON.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement. Step 4: Run, expect all pass.**
- [ ] **Step 5: Commit** `feat(data): USDA CSV build script`

### Task 7: Generate `foods.json` and the lazy loader (needs Himani)

**Files:** Create `src/data/foods.json` (generated), `src/data/load-foods.ts`, `src/data/foods.test.ts`. Modify `README.md` (data section: download URLs, exact releases, how to rebuild).

**Interfaces:** Produces `function loadFoods(): Promise<Food[]>` (dynamic `import()` of both JSON files, merged, label foods last)

- [ ] **Step 1: Get the data.** The workspace shell can't reach USDA. Himani downloads the SR Legacy (2018-04) and latest Foundation CSV zips from https://fdc.nal.usda.gov/download-datasets and attaches them, or approves a browser download. Record the Foundation release date.
- [ ] **Step 2: Write the failing test** `src/data/foods.test.ts`: for every food in `usda-verified.json` with `dataType` other than Branded, the generated food with that `fdcId` matches each listed value within 0.01; `loadFoods()` returns both label foods.
- [ ] **Step 3: Run `npm run data:build ...`, then `npm test`.** Expected: all pass. A mismatch means the mapping is wrong; fix the script, not the test.
- [ ] **Step 4: Check the budget:** `gzip -c src/data/foods.json | wc -c` is at most 1048576.
- [ ] **Step 5: Commit** `feat(data): generate foods.json from USDA SR Legacy and Foundation`

### Task 8: Finish

- [ ] **Step 1:** `npm test && npm run build && npx oxlint`, and `grep -rnP "\x{2014}" src scripts docs` prints nothing.
- [ ] **Step 2:** Review with `code-review-and-quality`; fix findings.
- [ ] **Step 3:** Ask Himani to approve the push and PR (base `chore/agent-skills-setup` until it merges), with the template filled and HIM-194 linked.
