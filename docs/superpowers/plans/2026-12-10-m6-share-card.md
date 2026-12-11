# M6 Share Card, README and CONTRIBUTING Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 1080 x 1080 share card made in the browser from the results screen, plus a launch README and a CONTRIBUTING guide.

**Architecture:** A pure function turns the results into the card's text. A canvas function draws that text, the rings and the mascot (serialized from a hidden `<Mascot>`) onto a 1080 x 1080 canvas. A small component shows a preview with a Download button, and a Share button where the browser can share files. No new dependency, no network.

**Tech Stack:** React 19, TypeScript, Vite, Vitest (pure-function tests, as in the rest of `src/components`), Canvas 2D, Web Share API.

**Spec:** `docs/superpowers/specs/2026-12-10-m6-share-card-readme-design.md`

## Global Constraints

- No em dashes in code, comments, copy or docs.
- Every number on the card comes from the same `RecipeResult` the screen shows, formatted with `formatNumber` the way the macro cards format it: kcal with 0 decimals, protein and fiber with 1.
- No network call and no key to make the card. Fonts are the self-hosted Fredoka and Inter (`@fontsource`).
- Palette: the flat `--night` background (#1a2247), cream card (`--card-2` #f9f2e2), berry ink (`--berry-deep` #2e3a87), pink only for shapes. Not the town illustration (removed in PR #29).
- Card: 1080 x 1080 PNG, footer "iamhimanishah.github.io/breakfast-equation" and "Data: USDA FoodData Central".

## Review Focus

1. A long title, or one with emoji: it wraps to at most two lines with an ellipsis and never overflows the card.
2. Incomplete results (`result.complete` false): the card says "Incomplete: N lines left out", as clear as the screen's warning.
3. A counted AI estimate: the card says "Includes an AI estimate"; with both notices, both show.
4. Fonts that fail to load: the card still draws, with the fallback font, and never draws blank text.
5. A browser without `navigator.canShare` or without file sharing: no Share button, and Download still works.

---

### Task 1: The card's text

**Files:**
- Create: `src/components/results/share-card-data.ts`, `src/components/results/share-card-data.test.ts`
- Modify: `src/components/results/ResultsScreen.tsx` (import `HEADLINE` from the new file instead of defining it)

**Interfaces:**
- Produces:
  - `HEADLINE: Record<Mood, string>` (moved, values unchanged)
  - `interface ShareCardData { title: string; headline: string; mood: Mood; kcal: string; protein: string; fiber: string; microHits: number; notices: string[]; fileName: string }`
  - `shareCardData(input: { title?: string; result: RecipeResult; hasEstimate: boolean }): ShareCardData` (it takes only what the card shows, so a slot change doesn't redraw it)
  - `shareCardAlt(data: ShareCardData): string` (the preview's alt text)
  - `fitLines(text: string, measure: (s: string) => number, maxWidth: number, maxLines: number): string[]`

- [ ] **Step 1: Write the failing tests:**
  - From an analyzed fixture recipe: `kcal`, `protein` and `fiber` equal `formatNumber(per.kcal, 0)`, `formatNumber(per.protein, 1)` and `formatNumber(per.fiber, 1)`. `microHits` equals `venn1(per, result.hits).microHits`. `mood` and `headline` match `moodFor` and `HEADLINE`.
  - No title gives "My breakfast".
  - `notices`:
    - empty for a complete recipe with no estimate;
    - `['Includes an AI estimate']` when `hasEstimate` is true;
    - `['Incomplete: 1 line left out']` or `['Incomplete: 2 lines left out']` from `result.errors.length` when `result.complete` is false;
    - both, estimate first.
  - `fileName`: "Cocoa Berry Oats!" gives `breakfast-equation-cocoa-berry-oats.png`, and no title gives `breakfast-equation.png`.
  - `fitLines` with `measure = (s) => s.length` and `maxWidth` 10:
    - "short" gives `['short']`;
    - a 30-character title gives two lines, the second ending in "…";
    - a word wider than the line breaks between characters and carries on to the next line; a hyphenated title breaks after a hyphen;
    - an emoji (a flag, a joined emoji) is never cut in half.
- [ ] **Step 2: Run** `npx vitest run src/components/results/share-card-data.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.** Wrap between words and after hyphens; break a word wider than the line between graphemes (`Intl.Segmenter`), finding the longest prefix that fits by halves. Only when the text runs out of lines, cut the last line until it fits with "…".
- [ ] **Step 4: Run** the same command, then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 2: Drawing the card

**Files:**
- Create: `src/components/results/share-card-draw.ts`

**Interfaces:**
- Consumes: `ShareCardData`, `fitLines`.
- Produces: `drawShareCard(canvas: HTMLCanvasElement, data: ShareCardData, mascotSvg: string): Promise<void>`. It sets the canvas to 1080 x 1080. It waits for `document.fonts.load` of Fredoka 600 and Inter 400/600 (a rejection is caught, and the fallback font draws). It draws the mascot from `mascotSvg` as an image (a `data:image/svg+xml` URL). For the sleepy mood it draws the "z" on the canvas. It draws the 12-segment ring with `microHits` segments in `--berry` and the rest in `--bloom-soft`.

Canvas output can't be unit tested in this repo (no DOM test setup). It is checked in the browser in Task 4, against the sketch in the spec.

- [ ] **Step 1: Implement** with the layout from the spec sketch:
  - the mascot top left;
  - the headline, then the title (two lines at most, via `fitLines` with `ctx.measureText`), then "per serving";
  - three stat columns;
  - the ring, with "N of 12 micronutrients at target" under it;
  - the notices, joined with " · ", only when present;
  - the footer.
- [ ] **Step 2: Run** `npx tsc -b`. Expected: no errors.
- [ ] **Step 3: Commit.**

### Task 3: The share card on the results screen

**Files:**
- Create: `src/components/results/ShareCard.tsx`
- Modify: `src/components/results/ResultsScreen.tsx`, `src/styles/app.css`

**Interfaces:**
- Consumes: `shareCardData`, `drawShareCard`, `Mascot`.
- Produces: `ShareCard({ title, result, hasEstimate }: { title?: string; result: RecipeResult; hasEstimate: boolean })`. `ResultsScreen` passes `estimateLines(lines).length > 0`.

- [ ] **Step 1: Implement.**
  - It renders a hidden `<Mascot mood>` (inside `hidden`, `aria-hidden`) and serializes its `<svg>`.
  - It draws to an offscreen canvas when `result`, `lines` or `title` change, and turns it into a PNG `Blob` and an object URL. The URL is revoked on change and on unmount.
  - It shows:
    - a heading "Share card";
    - the preview `<img>`, with alt text that reads the card: "Share card: <headline> <title>. Per serving: <kcal> kcal, <protein> g protein, <fiber> g fiber, <N> of 12 micronutrients at target." plus the notices;
    - a "Download image" link (`<a download={fileName}>` styled as a button);
    - a "Share" button, only when `navigator.canShare?.({ files: [file] })` is true. It calls `navigator.share({ files: [file], title })`, and ignores `AbortError`.
  - While drawing, the buttons are hidden and "Making your card..." shows.
- [ ] **Step 2: Place it** in `ResultsScreen` right after the headline and the estimate notice.
- [ ] **Step 3: Run** `npm run build`, `npx oxlint` and `npm test`. Expected: all pass.
- [ ] **Step 4: Commit.**

### Task 4: Check the card in a browser

- [ ] **Step 1:** In Chrome with Playwright at 1280 and 390 px, analyze the sample recipe and save the downloaded PNG. Check that it is 1080 x 1080 and that it matches the spec sketch. Repeat with:
  - a 60-character title with an emoji;
  - an unticked-but-failed line, so the recipe is incomplete;
  - an AI estimate line, by stubbing `estimateLines` input via a manual-source line with `source: 'estimate'` in a test recipe.
- [ ] **Step 2:** Run axe on the results screen at both widths. Expected: no violations.
- [ ] **Step 3:** Check the console has no errors, and the network shows no new requests when the card is made.
- [ ] **Step 4:** Open the PR, with the card PNGs in its body as screenshots.

### Task 5: README and CONTRIBUTING (second PR)

**Files:**
- Modify: `README.md`
- Create: `CONTRIBUTING.md`, `docs/images/share-card.png` (the sample recipe's card from Task 4)

- [ ] **Step 1: Write the README** with the sections and order in the spec. Keep "Refreshing the food data" and "Develop" from today's README. The scoring section states:
  - targets are 25% of the daily value for women 19 to 50;
  - a micronutrient hits at or above its target;
  - the three balance circles are protein 20 g, fiber 6 g, and 8 of 12 micronutrients (check `score.ts` for the exact thresholds before writing);
  - the four moods;
  - the polyphenol badge is shown but not scored.
- [ ] **Step 2: Write CONTRIBUTING** with the sections in the spec.
- [ ] **Step 3: Check** every claim in both files against the code, and every link. No em dashes.
- [ ] **Step 4: Commit and open the PR.**
