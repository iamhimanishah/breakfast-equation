# M2: USDA data build, nutrition engine and unit conversion

Linear: [HIM-194](https://linear.app/himanishah/issue/HIM-194/m2-usda-data-build-nutrition-engine-and-unit-conversion)
Status: draft, awaiting Himani's approval

## Intent

Breakfast Equation tells a reader what is in a recipe, with every number traceable to a source. M2 builds the part everything else stands on: the nutrient data and the math. No UI and no parser yet. If the engine reproduces the numbers already published in Part 2 of "Stop Collecting Breakfast Recipes", readers can trust the tool and the article to agree.

## Goals

1. A build script that turns the USDA SR Legacy and Foundation CSV downloads into one compact JSON file the site bundles.
2. A pure TypeScript nutrition engine: totals per recipe and per serving, each ingredient's contribution to each nutrient, and the 12-point micronutrient score.
3. Unit conversion from household units to grams, using USDA portion weights first and a documented fallback table second.
4. Tests that run the 10 Part 2 recipes through the engine and match the article.

## Non-goals (later milestones)

- Parsing pasted text (M3). M2 takes ingredients that are already structured: food, amount, unit.
- Any screen or component (M4).
- Branded food search and LLM estimates (M5).
- The relative "score out of 100" from the article's appendix. It ranks combinations against each other, so it has no meaning for one recipe.

## Anti-goals (failure even if it works)

- A number with no source. Every food carries its USDA `fdcId`, or is marked as a label entry with its brand.
- A missing value silently treated as zero. If a source doesn't list a nutrient, the engine counts it as zero, matching the article, and records an assumption ("NOW Sports pea protein lists no B12; counted as 0").
- Tests made to pass by widening tolerances. A mismatch with the article gets investigated, and the cause is written down.

## Constraints

- TypeScript, no new runtime dependencies for the engine. Vitest for tests (dev dependency).
- The engine is framework-free (`src/engine/`), so M3 to M5 and tests can call it without React.
- Nutrients, per 100 g: energy (kcal), protein, carbohydrate, fat, fiber, and the 12 scored micronutrients: iron, calcium, magnesium, potassium, vitamin D, B12, vitamin A (mcg RAE), vitamin C, vitamin E, omega-3 (ALA), zinc, selenium.
- Vitamin A counts only when given in mcg RAE. IU values are not converted (the article does the same with fortified soy milk), and that becomes an assumption.
- Targets: 25% of the daily values for women 19 to 50, from the NIH Office of Dietary Supplements fact sheets and the National Academies DRIs, the same values as Part 1. Each target cites its source.
- No em dashes anywhere.

## Approaches (picked: A)

- **A. Script generates compact JSON, and the JSON is committed (picked).** Builds are repeatable, and data changes show up as reviewable diffs. The cost is a few MB in the repo.
- B. CI downloads USDA data and generates on every build. Lighter repo, but every deploy depends on USDA being up, and numbers could change between deploys without anyone reviewing it.
- C. Call the USDA API from the browser. Dropped: rate limits made this slow during the article research, and it would need a key in the client.

## Design

### Data build (`scripts/build-usda.ts`)

- Input: paths to the unzipped SR Legacy (2018-04) and Foundation CSV folders. The script does not download anything. The README lists the download URLs and the exact release used.
- Output: `src/data/foods.json`. Each food has `fdcId`, `name`, `dataset` (`sr_legacy` | `foundation`), the nutrients above per 100 g (missing ones left out, not zeroed), and its portions (`description`, `grams`) from USDA's portion table.
- Size budget: at most 1 MB gzipped. The site loads it with a dynamic import on first analysis, so the landing page stays fast.
- Running the script twice on the same input produces byte-identical output (stable sort by `fdcId`).

### Label foods (`src/data/label-foods.json`)

A small hand-kept file for branded items until M5 brings branded search. It starts with the two brand-label entries the article uses, copied from `usda_verified.json`: NOW Sports pea protein (`fdcId` 2586352) and Silk Simply Plain soy yogurt (`fdcId` 2751967). Each entry has its USDA Branded `fdcId`, brand, and label values per 100 g, with unlisted nutrients left out.

### Verified reference values (`src/engine/__fixtures__/usda-verified.json`)

Duet's `usda_verified.json`, committed as is: 37 foods with `fdcId`, source URL and per-100 g values, where `null` means USDA lists no value. It is the source for the fixture tests, so the engine math is tested independently of the CSV build. A second test checks that `foods.json` gives the same values for those `fdcId`s, which tests the build script.

Omega-3: use `ala_n3` (18:3 n-3 c,c,c) where USDA lists it, otherwise `ala18_3` (18:3 total), and record an assumption when the total is used.

### Engine (`src/engine/`)

- Input: a list of ingredients, each with a food (from `foods.json` or `label-foods.json`), an amount and a unit, plus the number of servings.
- Converts each amount to grams (see below), then computes totals, per-serving values, each ingredient's share of every nutrient, and which of the 12 micronutrients reach their per-serving target.
- Polyphenols, per the HIM-192 decision: the engine returns a separate `polyphenols: boolean`, true when the recipe contains a food from the article's list (berries, cocoa, apple, coffee, cardamom, cinnamon). It is never part of the 12-point score.
- Returns an `assumptions` list: each unit fallback used, each unlisted nutrient counted as zero, each IU value skipped.

### Unit conversion

1. If the food has a USDA portion matching the unit ("1 cup", "1 tbsp"), use its grams.
2. Otherwise use the fallback table in `src/engine/units.ts`: weight units by definition (oz, lb, kg), volume units through the food's own cup weight where USDA has one, and documented constants where it doesn't (for example, "pinch = 0.4 g"). Every fallback use adds an assumption.
3. Pieces ("1 banana") use USDA's per-item portion. With no such portion, the engine reports an error for that line rather than guessing.

### Tests

- `src/engine/__fixtures__/part2-recipes.ts`: the 10 Part 2 recipes as structured ingredients, one serving each, listing only the ingredients the article counts. The article skips flavorings other than cocoa, so the fixtures do too, with a comment saying why. Each fixture records the article's protein, fiber and micros-hit numbers.
- Checks per recipe: protein and fiber within 1 g of the article (it rounds to whole grams). The engine's micronutrient hits plus 1 if `polyphenols` is true must equal the article's "of 13" number exactly.
- Unit tests for conversion, totals and per-serving math, the IU rule and the unlisted-nutrient rule.
- CI: the deploy workflow runs `npm test` before building, and a `pull_request` job runs build, lint and test.

## Left to the builder

- Exact USDA nutrient IDs (for example, which ALA field to prefer). Document the choice in the script.
- File layout inside `src/engine/`, and type names.

## Calls I made (check these)

1. The tolerance: 1 g for protein and fiber, exact for the micros count.
2. The 1 MB gzipped size budget, loaded on first analysis.
3. `label-foods.json` as a stopgap for the two branded items until M5.
4. Pieces with no USDA portion are an error, not a guess.
5. CI gets a PR check in this milestone, which also covers a suggestion from the PR #1 review.
