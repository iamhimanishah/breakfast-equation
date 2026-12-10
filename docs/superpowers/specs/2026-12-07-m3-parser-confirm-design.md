# M3: Rule parser, food matcher and confirm screen

Linear: [HIM-195](https://linear.app/himanishah/issue/HIM-195/m3-rule-parser-and-confirm-screen)
Status: choices made by Claude on 2026-12-07 at Himani's request ("choose your recommendation and build it"). Himani picked the matching strategy, the after-confirm table and the search approach; the rest are Claude's calls, listed at the end.

## Intent

Someone pastes a recipe and gets its nutrition, with every number traceable. M2 built the math. M3 turns pasted text into the structured ingredients the engine needs, and shows each guess on a confirm screen so the person can fix it before anything is counted. No LLM: rules first, and anything the rules can't settle is flagged rather than guessed.

## Goals

1. A rule parser for pasted ingredient lists: amounts (including fractions, mixed numbers, unicode fractions and ranges), units, food names, notes, and servings ("serves 4").
2. A food matcher: a curated shortlist first, then a ranked search over the bundled USDA foods, with a confidence level and a plain-language reason for every match.
3. A confirm screen: each line shows its matched food, amount, unit, grams, source badge and confidence, and every field can be edited, including entering values by hand from a label.
4. After confirming, a plain numbers table straight from the engine (per-serving macros, the 12 micronutrients against their targets, the score, assumptions). M4 replaces it with the real results screen.
5. **Done when:** all 10 Part 2 recipes, pasted as text, parse and match to the same foods and grams as the M2 fixtures, and reproduce the same protein, fiber and points. Lines the rules can't settle are clearly flagged.

## Non-goals

- The real results screen, rings, Venn and mascot moods (M4).
- LLM parsing and branded search (M5). The confirm screen's "enter values by hand" covers branded items until then.
- Typo tolerance in search.
- Parsing cooking steps. A line that is only a "Directions", "Method", "Instructions", "Steps", "Preparation", "Notes", "Tips" or "Nutrition" heading ends the ingredient list. Time labels ("Prep time: 5 min", "- Total time: about 15 min", "Ready in 15 minutes") are skipped, except a line that gives servings ("Total: 2 servings"), which is read as servings.

## Anti-goals

- A silent wrong match. A match the rules aren't sure of is flagged, and the person sees why it was picked.
- A guessed gram weight. Units with no USDA weight stay an error on that line until the person picks a unit or types grams (the M2 rule).
- A line silently dropped. Lines that aren't counted (no amount, "optional", "to taste") are shown, unticked, with the reason.

## Approaches

### Matching (Himani picked A)

| | Approach | Pros | Cons |
|---|---|---|---|
| **A** | **Curated shortlist, then ranked search (picked)** | Part 2 staples match exactly; the shortlist is reviewable and easy to extend; search still covers everything else | The shortlist needs upkeep as new staples show up |
| B | Ranked search only | Nothing to maintain | Staples like "rolled oats" and "banana" rank badly in USDA naming; some Part 2 lines would be flagged or wrong |
| C | Shortlist only, otherwise ask | Never a wrong silent match | Manual picking for anything outside the list until M5 |

### Search (Himani picked A)

| | Approach | Pros | Cons |
|---|---|---|---|
| **A** | **Our own scorer, no new library (picked)** | Knows USDA naming habits (raw beats prepared; baby food, candy and brands rank lower); every pick has a reason we can show; nothing added to the bundle; fully tested | No typo tolerance |
| B | Fuzzy library (Fuse.js, MiniSearch) | Typo tolerance | 10 to 25 kB more; still needs our USDA penalties on top; scores harder to explain |
| C | Index prebuilt by the data Action | Fastest search | More pipeline for speed we don't need: scoring 8,291 names takes a few milliseconds |

### After confirm (Himani picked A)

| | Approach | Pros | Cons |
|---|---|---|---|
| **A** | **Plain numbers table (picked)** | M3 is usable end to end on the live site, and testable | A throwaway layout M4 replaces |
| B | Nothing until M4 | Smallest M3 | The live site still can't analyze anything |

## Design

### Parser (`src/engine/parse.ts`)

`parseRecipe(text: string): ParsedRecipe` with `{ title?, servings?, lines: ParsedLine[] }`. Each `ParsedLine` has `raw`, `amount?`, `unit`, `name`, `notes: string[]`, `optional`, and `assumptions: string[]`.

- Skips blank lines, bullets (`-`, `*`, `•`) and numbering (`1.`, `1)`). A line ending in `:` ("Ingredients:") is skipped.
- Servings: "serves 4", "(serves 4)", "Serves: 4", "makes 4 servings", "4 servings", "yield: 4". The first line with no amount becomes the title (with any servings phrase removed).
- Amounts: `2`, `1.5`, `1/2`, `1 1/2`, `½`, `1½`, `a`/`an`/`one` (1). Ranges ("2-3", "2 to 3") use the midpoint and record an assumption.
- Units: weight (g, kg, oz, lb and spelled-out forms), volume (ml, l, tsp, tbsp, cup, fl oz, `T`/`t`), pinch/dash, and count words that often match a USDA portion (shot, scoop, slice, clove, handful, piece, packet, container). A size word right after the amount ("1 medium banana") becomes the unit, so it can match a USDA portion. Anything else after the amount is part of the name, with no unit (a piece count).
- "of" after a unit is dropped ("a pinch of salt"). A parenthetical right after the unit ("6 tbsp (90 ml) soy milk") is kept as a note. Parentheticals and trailing comma phrases in the name ("(frozen is fine)", ", chopped") become notes and are left out of matching. "optional" and "to taste" set flags.
- No amount: the line is kept but not counted, with the reason shown.

### Shortlist (`src/data/aliases.ts`)

`ALIASES: Record<string, { fdcId: number; note?: string }>`: normalized phrases to a food. It is seeded from the 37 verified foods (same IDs the M2 fixtures use) plus common breakfast extras (applesauce, baking powder, salt, vanilla, honey, maple syrup, cinnamon, eggs and others). A `note` becomes an assumption when it matters, for example "quinoa: cooked quinoa assumed" and "soy milk: fortified soy milk assumed". A test checks every ID exists in the bundled data.

### Matcher (`src/engine/match.ts`)

`createMatcher(foods): Matcher` prepares the foods once:

- Hides foods with an empty `per100g` (one Foundation food).
- For duplicate names, keeps the one with more values (ties: lower `fdcId`).

Then `matcher.match(name): Match` returns `{ food?, confidence: 'high' | 'medium' | 'low' | 'none', via: 'alias' | 'search', reason, candidates }`, and `matcher.search(query, limit)` serves the confirm screen's search box.

- Normalizing: lower case; punctuation to spaces; simple plurals ("berries" to "berry", "oats" to "oat"); "soy milk" and "soymilk" are the same; "yoghurt" is "yogurt".
- Shortlist first: the whole name, then the longest shortlist phrase inside the name ("sliced almonds" finds "almonds"). A shortlist match is high confidence.
- "A or B" ("soy or dairy milk") tries the first option and records which was picked.
- A line naming several foods ("mixed blueberries, blackberries and raspberries") splits into equal parts when every part matches the shortlist, with an assumption.
- Search score per food: how many query words appear in the food's name, with extra weight on its first comma part (USDA's main noun, as in "Bananas, raw"), a bonus for "raw", "dry", "plain", "unsweetened", and penalties for extra words, baby food, candy, ready-to-eat cereal, fast food, restaurant dishes, upper-case brand names, and foods missing kcal, protein, carbs or fat.
- Confidence: high for a shortlist match; medium when every query word is found and the top result clearly beats the next, or the runner-up is a variant of the same food (same main noun, such as green and gold kiwifruit); low when words are missing or the top two are close; none when nothing shares a word. Medium, low and none are flagged on the confirm screen, with the top candidates.
- Portion qualifiers: when the food has a portion like "tbsp, ground" and the line says "ground", that portion is used.

### Draft ingredients (`src/engine/draft.ts`)

`draftRecipe(parsed, matcher): DraftLine[]` joins parsing and matching into editable rows. `toIngredients(drafts)` turns them into the engine's `Ingredient[]`, and `draftAssumptions(drafts)` lists parse and match assumptions, which are shown together with the engine's own.

### Confirm screen and results table (`src/components/`)

- "Check ingredients" loads the foods (`loadFoods()`), with a "Loading foods" state. On failure it shows "Try again" and "Reload the page" (PR #14).
- `ConfirmIngredients`: a servings field, and one row per line, which shows:
  - the line as typed
  - a counted checkbox
  - the amount
  - a unit dropdown (standard units plus the food's own USDA portions)
  - the grams, worked out live with `toGrams`, or the error
  - the matched food with its source badge (USDA SR Legacy, USDA Foundation, Label, By hand) and a confidence flag with its reason
  - "Change food", which opens the candidates and a search box
  - "Enter values by hand", which takes per-100 g values from a label

  Flagged rows are highlighted and listed at the top.
- `ResultsTable` shows per-serving kcal, protein, carbs, fat and fiber; each of the 12 micronutrients with its target and whether it is hit; the score out of 12; the polyphenol badge; assumptions; and lines left out.
- Accessible: real labels on every field, flags announced in text (not color alone), keyboard reachable, and usable at mobile width.

### Tests

- Parser unit tests for each rule above.
- Matcher tests on the real `foods.json`: each shortlist phrase, the search picks for common words (banana, blueberries, honey, Greek yogurt), the penalties, the confidence levels, and the hidden and duplicate foods.
- The Part 2 test: each of the 10 recipes as pasted text parses and matches to the fixture foods and grams, and reproduces protein and fiber within 0.2 g and the exact points.
- Component tests are left out (no DOM test setup yet); the screen is checked in a browser at desktop and mobile widths.

## Calls Claude made (check these)

1. Lines marked "optional" are listed but not counted by default, as in the article. Untick or tick to change.
2. Flavorings with an amount ("1/2 tsp vanilla") are counted. The Part 2 fixtures still leave them out, as the article did, so the test pastes them and leaves them unticked.
3. "Quinoa" means cooked and "soy milk" means fortified soy milk, as in the M2 fixtures, each shown as an assumption.
4. Foods missing kcal, protein, carbs or fat rank lower and show a warning when picked.
5. Values entered by hand are a "By hand" source, cited as "entered from a label by you", per the cited-source rule.
6. No component test framework is added in M3.
7. Vite's chunk-size warning limit is raised to 3,600 kB, just above the intentional food data chunk, so any other oversized chunk still warns.
