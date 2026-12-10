# M6: Share card, README and launch

Linear: [HIM-198](https://linear.app/himanishah/issue/HIM-198/m6-image-card-export-readme-and-launch)
Status: draft for Himani's approval. Himani picked the four choices marked "(Himani)" on 2026-12-10; the rest are Claude's calls, listed at the end.

## Intent

M1 to M5 built the tool. M6 makes it something people share and something other people can run. Someone who analyzes a breakfast should be able to post the result to Instagram or Substack in one step, and a developer landing on the repo should understand what it does, where every number comes from, and how to run their own copy, Worker included.

## Goals

1. A share card made in the browser from the results screen: a 1080 x 1080 PNG (Himani).
2. The card leads with the mood and the key numbers (Himani): mascot in its mood, the headline ("Champion berry!"), the recipe title, per-serving kcal, protein and fiber, and one ring with 12 segments showing how many of the 12 micronutrients hit their target.
3. Download on every device, plus the phone share sheet where the browser can share a file (Himani).
4. A footer with the site link and "Data: USDA FoodData Central" (Himani).
5. A README rewritten for launch: what it does, how a recipe is read, data sources, how the scoring works, AI help and its limits, self-hosting the Worker, refreshing the data, developing, contributing, license.
6. A CONTRIBUTING guide.
7. A launch checklist, with the steps only Himani can do.

## Non-goals

- A story-size (1080 x 1920) card, carbs and fat on the card, or a ring per micronutrient. All left out by Himani's choices; easy to add later.
- Posting to Instagram or Substack directly (no APIs, no accounts).
- A server-side image service.
- v2 items from HIM-198: the profile panel, Himani's own mascot art, more polish.

## Anti-goals

- A number on the card the results screen doesn't show, or a card that looks more certain than the screen. If any counted line uses an AI estimate, the card says so. If the results are incomplete (`result.complete` is false, the case where the screen warns that some lines were left out), the card says the numbers are incomplete and how many lines were left out ("Incomplete: 2 lines left out"), as clear on its own as the screen's warning. Lines the person unticked, marked optional or gave no amount to are their choices on the confirm screen, and the results screen doesn't headline them, so the card doesn't either.
- Any network call or key to make the card.
- A card that differs from what the person sees because of fonts that didn't load.

## The card

```
+------------------------------------------+
|  [mascot, mood]     Champion berry!      |
|                     Cocoa berry oats     |
|                     per serving          |
|                                          |
|   412 kcal     24 g protein   11 g fiber |
|                                          |
|        ( ring, 12 segments, 9 lit )      |
|        9 of 12 micronutrients at target  |
|                                          |
|  Includes an AI estimate · Incomplete:   |
|  1 line left out             (only when) |
|------------------------------------------|
|  iamhimanishah.github.io/breakfast-...   |
|  Data: USDA FoodData Central             |
+------------------------------------------+
```

- Winter night palette from the redesign: a flat `--night` background (not the licensed town illustration, whose license may not cover images people post), a cream card, berry ink, and pink only for shapes.
- Numbers are per serving, from the same `RecipeResult`, rounded by the same rule as the results screen's macro cards (`MACRO_DECIMALS` in `src/components/format.ts`).
- Recipe title: the parsed title, or "My breakfast" when there is none. It wraps to two lines, breaking between words, after a hyphen, or (for a word wider than the line) between characters, never inside an emoji; a title too long for two lines ends with an ellipsis.
- A "Share card" area at the top of the results screen, under the headline: a preview of the card (scaled down, with alt text that reads the numbers), a "Download image" button, and a "Share" button only where `navigator.canShare({ files })` is true.
- File name: `breakfast-equation-<title-slug>.png`.

## Approaches

1. **Draw on a canvas (picked).** Draw the card with the Canvas 2D API: text with the page's own Fredoka and Inter after `document.fonts.load`, rings with arcs, and the mascot SVG drawn as an image from `renderToStaticMarkup`. No new dependency, and the fonts are the ones already loaded. Cost: the layout is code, not CSS.
2. SVG card with fonts embedded as base64, drawn to a canvas. The layout is declarative, but it ships the font files twice and SVG text wrapping is manual anyway.
3. An HTML-to-image library (html-to-image or similar). Reuses CSS, but adds a dependency, and font and background-image capture is unreliable across browsers, which breaks the third anti-goal.

## README and CONTRIBUTING

- README sections: what it is (with a card image), live site, how it works (paste, parse, confirm, results), where the numbers come from (SR Legacy, Foundation, Branded; NIH and National Academies targets), how the scoring works (25% of the daily value for women 19 to 50; a micronutrient hits at or above target; the three balance circles; the moods; the polyphenol badge is shown but not scored), AI help (the Worker reads lines the rules can't and estimates brands USDA doesn't have, always flagged; without a Worker the site works without AI), self-hosting the Worker (summary plus a link to `docs/deploy-worker.md`), refreshing the food data (kept from today's README), develop, contributing, credits (the background illustration's artist and license, from Himani), license.
- CONTRIBUTING: how to report a wrong number (with the recipe line and the USDA food), how to set up and run the site and Worker tests, the PR template, and the house rules (every number cites a source, no keys in the client, no em dashes, tests first).

## Launch checklist (Himani)

1. Give Claude the background illustration's artist credit and license terms for the README.
2. Deploy the Worker (`docs/deploy-worker.md`) and set the `VITE_WORKER_URL` repo variable.
3. Run the live check in step 6 of the deploy guide.
4. Run the "Fetch USDA Branded test data" Action, so the Worker tests use real data (HIM-212).
5. Merge the M6 PRs and check the live site on a phone: make a card, share it to Instagram.
6. Announce: the Substack post and social.

## What's left to the builder

- Exact sizes, spacing and the ring's look, within the palette and the sketch.
- The sleepy mascot's "z" uses Fredoka, which an SVG drawn as an image can't load: draw it on the canvas instead.
- How the preview is scaled on mobile.

## Claude's calls

- Drawing on a canvas (approach 1).
- The estimate and left-out notice on the card (follows the sourcing rule), counting only the lines the screen itself warns about.
- A flat night background on the card, not the illustration, so no shared image depends on the illustration's license.
- "My breakfast" when there's no title, and the file name.
- The README's section order and the CONTRIBUTING contents.
- The card is a separate PR from the README and CONTRIBUTING, so the docs can show a real card image.
