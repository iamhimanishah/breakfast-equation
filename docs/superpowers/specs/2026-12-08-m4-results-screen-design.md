# M4: Results screen

Linear: [HIM-196](https://linear.app/himanishah/issue/HIM-196/m4-results-screen-numbers-rings-venn-slots-mascot)
Status: approved by Himani on 2026-12-08, after a mockup. Himani picked the four choices marked "(Himani)"; the rest are Claude's calls, listed at the end.

## Intent

M3 ends in a plain table. M4 turns it into the screen the article promises: the breakfast framework from Part 1, scored for the recipe someone pasted, in a way that feels like a small game (rings that fill, circles that light, a berry that cheers) without hiding a single assumption.

## Goals

1. Calories, protein, carbs, fat and fiber, per serving and per recipe.
2. The 12 micronutrients as progress rings against 25% of the DRI for women 19 to 50, with the polyphenol badge beside them (unscored, as HIM-192 decided).
3. A per-ingredient breakdown.
4. Both Part 1 Venns, lit by this recipe.
5. The slot view: flavor, base, fruit, seeds, nut, protein.
6. The placeholder mascot reacting to the result.
7. An assumptions panel, grouped by food, with a link to the USDA source for every food.

## Non-goals

- A body-weight protein target (a profile is v2).
- Re-ranking recipes with Part 2's weighted score (protein 5, fiber 4, micros 3, prep 2, flavor 1). The tool shows the parts, not that score.
- The image card export (M6).
- Final mascot art (Himani draws it; the `mood` prop stays the swap point).

## Anti-goals

- A number with no source on screen.
- A "hit" that rounding fakes (keep `formatAgainstTarget`).
- A Venn or slot that claims more than the data shows.

## Decisions

### Targets (Himani)

- Protein: **20 g per serving**, the low end of Part 1's 20 to 30 g. The ring fills as progress, so 18.4 g reads 92%, close but not hit.
- Fiber: **6 g** (25% of the 25 g DRI, as Part 1 says).
- Calories: **400 kcal** shown as a reference band (25% of 1,600 kcal, the low end of the adult women range in the Dietary Guidelines for Americans 2020-2025), not scored.
- Carbs and fat: shown as numbers, no target (Part 1 sets none).

These live in `src/engine/targets.ts` beside the micronutrient targets, each with its source link (Part 1's Schoenfeld and Aragon 2018 for protein, the National Academies fiber DRI).

### Venn 1: macros, micros, fiber (Himani)

Each circle lights when its target is met:

| Circle | Lights when |
|---|---|
| Macros | protein per serving is at least 20 g |
| Fiber | fiber per serving is at least 6 g |
| Micros | at least 8 of the 12 micronutrient targets are hit |

The overlap in the middle lights only when all three do. The 8 of 12 is Claude's number (two thirds), stated on screen.

### Venn 2: protein, carbs, fat (Himani)

Like the Part 1 diagram: each counted ingredient sits in the circles it feeds. An ingredient feeds a macro when both hold:

- that macro supplies at least 12% of the ingredient's own energy, counting protein at 4 kcal/g, net carbs (carbs minus fiber) at 4 kcal/g and fat at 9 kcal/g
- the ingredient gives at least 1 g of it per serving (so a berry's 0.5 g of protein doesn't count)

Checked on the sample recipe, this reproduces Part 1's examples: oats and soy milk land in all three, flax and almonds in protein and fat, berries and applesauce in carbs, and salt and baking powder in none. No pass or fail. A first draft used 10% of energy alone, which put blackberries and raspberries in all three circles. 12% rather than 15% leaves margin for almonds, whose protein is 15.0% of their energy.

### Slots (Himani)

Each shortlist entry gets a `slot`: flavor, base, fruit, seeds, nut or protein (a food with no slot, such as water or salt, gets none). A food matched by search, or entered by hand, starts as "Not in a slot" with a dropdown to pick one. The slot view shows the six slots with what fills each, flags an empty slot ("empty: add one for balance") and a third fruit (Part 1 allows up to two). A typed line counts once in its slot even when it was split into several foods, so "mixed blueberries, blackberries and raspberries" is one fruit pick (approved with the mockup). Changing a slot changes no number.

### Mascot mood (Claude)

One mood step per lit Venn 1 circle:

| Lit circles | Mood |
|---|---|
| 0 | sleepy |
| 1 | okay |
| 2 | happy |
| 3 | champion |

Checked against the Part 2 numbers (micros here exclude the polyphenol point):

| Recipe | Protein | Fiber | Micros | Lit | Mood |
|---|---|---|---|---|---|
| #1, #2, #6 | 24.7 to 28.7 g | 7.6 to 15 g | 9 of 12 | 3 | champion |
| #8 | 20.1 g | 8.5 g | 9 of 12 | 3 | champion |
| #3, #5 | 26.3 to 35.1 g | 10.4 to 15.3 g | 7 of 12 | 2 | happy |
| #4 | 27.8 g | 8.3 g | 6 of 12 | 2 | happy |
| #10 | 18.3 g | 11.9 g | 8 of 12 | 2 | happy |
| #7 | 18.0 g | 9.3 g | 7 of 12 | 1 | okay |
| #9 | 18.4 g | 9.7 g | 5 of 12 | 1 | okay |

## Approaches (how it gets built)

| | Approach | Pros | Cons |
|---|---|---|---|
| **A** | **Hand-built SVG components (picked)** | Matches the existing `ProgressRing` and `Mascot`; full control of the look; tiny bundle cost; accessible text alongside every graphic | More code to write than a library |
| B | A chart library (Recharts, Nivo) | Ready-made rings | About 100 kB or more, still no Venn, and a look that fights the Blueberi theme |
| C | Canvas drawing | Fast for many shapes | Not accessible without a full text twin; overkill for 12 rings |

## Layout

Top to bottom, single column, the same at mobile width:

```
[ mascot ]  Per serving: 437 kcal (about 400 target)
            "Happy berry: well balanced"   [per serving | whole recipe]

Protein 26 g  ████████░ 20 g      Fiber 15 g  ██████████ 6 g
Carbs 52 g    Fat 14 g

Micronutrients: 10 of 12  + polyphenol badge
( 12 small rings in a grid, each with value / target and a Yes or No )

The framework                     Venn 1 (lit circles)    Venn 2 (who feeds what)

Slots: Flavor | Base | Fruit (1 of 2) | Seeds | Nut | Protein   (+ Not in a slot)

Ingredients: per-line grams, kcal, protein, carbs, fat, fiber
Assumptions: grouped by food, each food linked to its USDA page
[ Back to the ingredients ]
```

Every graphic has the same facts in text (a caption, a list, or a visually hidden table), so a screen reader gets everything.

## Small items folded in

- HIM-196 nits: reword the negative-carb assumption to "(a small negative from how USDA calculates carbs)" and the `carbsFromNegative` comment to "(seen in some lean meats and fish)".
- HIM-209 for M4: group the assumptions list by food, and run axe on the results screen.

## Tests

- Unit tests (TDD) for the pure parts: macro targets, Venn 1 state, Venn 2 membership, slot assignment and the slot warnings, mascot mood (including the Part 2 table above), assumption grouping.
- The Part 2 recipes: mood and lit circles match the table above.
- The screen: checked in a browser at 1280 and 390 px, plus an axe run; no component test framework is added.

## Calls Claude made (check these)

1. Micros circle at 8 of 12 hits.
2. Venn 2 rule: 12% of the ingredient's own energy (net carbs) and at least 1 g per serving.
3. Mascot mood thresholds (table above).
4. Calories as a reference band, not scored.
5. A per-serving / whole-recipe toggle for the numbers; rings and Venns always use per serving, since the targets are per breakfast.
6. Slot changes live on the results screen, not the confirm screen.
7. Hand-built SVG, no chart library.
8. A split line counts as one pick in its slot.
