# M4 Results Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native, chosen for speed: the tasks share one screen and build on each other). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace M3's plain results table with the results screen in the approved design: macros with targets, 12 micronutrient rings, both Venns, the slot view, the mascot, a per-ingredient table and assumptions grouped by food.

**Architecture:** Pure scoring functions in `src/engine/score.ts` (macro targets, Venn 1, Venn 2, mood), slot logic in `src/engine/slots.ts`, assumption grouping in `src/engine/assumptions.ts`, all unit-tested. React components in `src/components/results/` render them with hand-built SVG.

**Tech Stack:** React 19, TypeScript, Vitest, existing CSS variables (Blueberi theme).

**Spec:** `docs/superpowers/specs/2026-12-08-m4-results-screen-design.md`

## Global Constraints

- Protein target 20 g, fiber 6 g, calories 400 kcal reference (not scored); carbs and fat have no target.
- Venn 1: protein >= 20 g, fiber >= 6 g, micros >= 8 of 12. Mood: 0 lit sleepy, 1 okay, 2 happy, 3 champion.
- Venn 2: a macro feeds when it is >= 12% of the ingredient's own energy (protein 4, net carbs 4, fat 9 kcal/g) and >= 1 g per serving.
- A typed line counts once in its slot; fruit allows two picks.
- Every number keeps its source; no rounding may make a miss look met.
- No em dashes; no new dependencies.

## Review Focus

1. A recipe with no counted lines (all unticked): every view must render without dividing by zero.
2. Servings other than 4 (1, 1.5): per-serving numbers drive targets; the toggle only changes the macro numbers and table.
3. A line split into several foods: one slot pick, several Venn 2 entries.
4. Hand-entered (manual) foods: no USDA link; they still get a slot via the dropdown.
5. A ring at 99.99%: must not show "100%".

---

### Task 1: Macro targets and HIM-196 wording

**Files:** Modify `src/engine/targets.ts`, `src/engine/analyze.ts`, `src/engine/analyze.test.ts`, `src/engine/types.ts`.

- [ ] Test: `MACRO_TARGETS` is `{ protein: { amount: 20, unit: 'g', sourceUrl }, fiber: { amount: 6, ... }, kcal: { amount: 400, unit: 'kcal', sourceUrl } }`.
- [ ] Reword the negative-carb assumption to "(a small negative from how USDA calculates carbs)" and update its test; change the `carbsFromNegative` comment.

### Task 2: Score (`src/engine/score.ts`)

**Produces:** `venn1(perServing, hits) -> { protein: boolean; fiber: boolean; micros: boolean; microHits: number; lit: number }`, `moodFor(lit) -> Mood`, `feeds(nutrients) -> { protein: boolean; carbs: boolean; fat: boolean }` (per-serving nutrients of one line).

- [ ] Tests: the Part 2 mood table from the spec (10 recipes); `feeds` on oats, soy milk, flax, almonds, blackberries, salt as the spec lists; empty nutrients give no circles.

### Task 3: Slots (`src/data/aliases.ts`, `src/engine/slots.ts`, `src/engine/draft.ts`)

**Produces:** `Alias.slot?: Slot`, `DraftLine.slot?: Slot`, `slotSummary(lines) -> { slots: { slot, picks: string[], warning?: string }[]; unslotted: DraftLine[] }`.

- [ ] Tests: every shortlist entry used by the Part 2 recipes has the slot the article gives; a split line is one pick; three fruit picks warn; an empty slot warns; uncounted lines are left out.

### Task 4: Assumptions by food (`src/engine/assumptions.ts`)

**Produces:** `groupAssumptions(assumptions, lines) -> { food: string; fdcId?: number; source?: Food['source']; notes: string[] }[]` (split on the first ": ", case-insensitive food match to a line for the link, "General" for the rest).

- [ ] Tests: grouping, the link lookup, and lines without a prefix.

### Task 5: Results screen components

**Files:** Create `src/components/results/` (`ResultsScreen.tsx`, `MacroCards.tsx`, `MicroRings.tsx`, `BalanceVenn.tsx`, `FeedsVenn.tsx`, `SlotView.tsx`, `IngredientTable.tsx`, `AssumptionList.tsx`); modify `App.tsx`, `ProgressRing.tsx` (never show 100% for a miss), `app.css`; delete `ResultsTable.tsx`.

- [ ] Wire into App with the lines (for slots and Venn 2) and a slot-change handler.
- [ ] Verify: build, lint, tests, browser at 1280 and 390 px, axe run.
