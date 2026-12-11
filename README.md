# Breakfast Equation

Paste a recipe and see what's really in it: calories, protein, carbs, fat, fiber and 12 micronutrients, per serving. Food values come from USDA FoodData Central or a label you enter, anything else is flagged, and every assumption is shown.

It grew out of Himani Shah's Substack article "Stop Collecting Breakfast Recipes", whose targets and diagrams it uses.

**Live site:** https://iamhimanishah.github.io/breakfast-equation/

![A share card from the site: "Champion berry!" for cocoa tri berry baked oats, 437 kcal, 25.4 g protein and 15.3 g fiber per serving, and 10 of 12 micronutrients at target](docs/images/share-card.png)

## How it works

1. **Paste** a recipe, one ingredient per line. A first line with no amount is read as the title, and "serves 4" sets the servings.
2. **Parse.** Rules read each line's amount, unit and food. They handle fractions ("1 1/2 cups"), ranges ("1-2 tbsp", where the middle is used and noted), "optional" lines (listed, but not counted until you tick them), and lines that list several foods ("blueberries, blackberries and raspberries", split evenly). They skip headings and time labels ("Prep time: 5 min"), and a "Directions" or "Method" heading ends the ingredient list.
3. **Confirm.** Each line is matched to a USDA food and turned into grams. Its source badge (for example "USDA SR Legacy") opens the food's FoodData Central page. Lines the site isn't sure about are flagged. For each line you can change the food, change the amount or unit, untick it, or enter the values from a label by hand. Nothing is counted until you analyze.
4. **Results.** The numbers per serving or for the whole recipe, the 12 micronutrients as rings against their targets, the article's two diagrams (the balance circles, and "Who feeds what" for protein, carbs and fat), the six breakfast slots, a per-ingredient table, and every assumption grouped by food. A food with notes links to its FoodData Central page there. A blueberry chef shows how balanced the breakfast is.
5. **Share.** The results screen makes a 1080 x 1080 card in your browser, like the one above, to download or share from your phone.

## Where the numbers come from

- **Foods:** [USDA FoodData Central](https://fdc.nal.usda.gov/). SR Legacy (April 2018, final) and Foundation Foods (release of 2026-10-29) ship with the site, and load when you click **Check ingredients**. So do two USDA Branded labels used by the article's recipes. Other USDA Branded Foods are searched on demand, when the optional Worker is set up.
- **Targets:** NIH Office of Dietary Supplements fact sheets and the National Academies DRIs. Each micronutrient target is 25% of the recommended daily intake (the RDA, or the AI where there is no RDA) for women 19 to 50: one breakfast in a four-meal day. Magnesium uses the value for ages 19 to 30. The results screen links the sources: the protein, fiber and calorie targets each to its study or guideline, and the micronutrient targets to the NIH fact sheets.
- **Hand-entered values** are labelled as yours. **AI estimates** are labelled as estimates everywhere they appear, and the results tell you to check the package.

## How the scoring works

- A micronutrient **hits** when the recipe gives at least its target per serving. Rounding never turns a miss into a hit.
- Three **balance circles**, from Part 1 of the article:
  - protein, lit at 20 g per serving: 0.4 g per kg per meal ([Schoenfeld and Aragon, 2018](https://pubmed.ncbi.nlm.nih.gov/29497353/)) gives about 20 to 30 g, and the low end is used;
  - fiber, lit at 6 g: about 25% of the 25 g a day [the National Academies recommend for women](https://nap.edu/read/11537/chapter/11);
  - micronutrients, lit when 8 of the 12 hit.
- The **mood** follows the circles: Sleepy berry with none lit, Okay berry with one, Happy berry with two, Champion berry with all three.
- Calories are shown against about 400 kcal for one breakfast as a reference, not scored: 25% of 1,600 kcal, the low end of the 1,600 to 2,400 kcal a day the [Dietary Guidelines for Americans 2020-2025](https://www.dietaryguidelines.gov/about-dietary-guidelines/previous-editions/2020-dietary-guidelines) (Appendix 2) estimate for adult women.
- The **polyphenol badge** shows when the recipe has foods the article links to polyphenols. The bundled USDA datasets have no polyphenol values, so the badge is not one of the 12 and is not scored.

## AI help (optional)

With the Cloudflare Worker deployed, the confirm screen gets two more buttons:

- **Ask AI** reads a line the rules can't, like "juice of half a lemon". The AI only names the amount, unit and food words; the site's own matcher still picks the USDA food, and the AI's reading is shown as a note.
- **Search brands** finds a product in USDA Branded Foods. When USDA doesn't have it, it can offer an AI estimate, flagged as an estimate and never cited as USDA.

The OpenAI and USDA keys live only in the Worker, never in the site. Only the one line or search term you ask about leaves your browser, and the Worker passes it on to OpenAI or USDA. The Worker reuses a reply for up to 24 hours and deletes it within a day after that. It stores replies under a hashed key (never the text itself), and its logs never hold the text. Without the Worker, the site works fully and the two buttons don't show.

## Self-host the Worker

[docs/deploy-worker.md](docs/deploy-worker.md) walks through it in about 20 minutes:

1. Create a Cloudflare account, and get an OpenAI key and a USDA FoodData Central key.
2. If your site isn't `https://iamhimanishah.github.io`, set `ALLOWED_ORIGINS` in `worker/wrangler.jsonc` to your site's origin (such as `https://<you>.github.io`). The Worker refuses calls from any other origin.
3. In the `worker` folder, run `npm ci`, `npx wrangler login` and `npx wrangler deploy`.
4. Add the two keys as Cloudflare secrets.
5. Set the `VITE_WORKER_URL` repository variable to the Worker's address, and re-run **Deploy to GitHub Pages**.

The Worker limits each visitor to 10 AI calls and 20 brand searches a minute, and the whole site to 300 AI calls a day and 800 brand searches an hour. All four limits are set in `worker/wrangler.jsonc`.

## Refreshing the food data

`src/data/foods.json` is built from USDA FoodData Central by `scripts/build-usda.ts` and committed, one food per line, so each refresh shows up as a line-by-line diff in its PR.

1. In the repo settings, under **Actions > General > Workflow permissions**, turn on **Allow GitHub Actions to create and approve pull requests**. You only need to do this once.
2. On the [FDC download page](https://fdc.nal.usda.gov/download-datasets), copy the newest **CSV** link under **Foundation Foods**. Paste only that link, which ends in `.zip`, not the page address. SR Legacy is final (April 2018), so its link doesn't change.
3. Go to **Actions > Build USDA data > Run workflow** and paste the Foundation link.
4. The Action builds `foods.json` and checks it against the 37 verified test foods (`npm run data:verify`). It then runs the tests and the site build, and opens a PR called `data: refresh USDA foods.json`.

To build locally from downloaded CSVs:

```bash
npm run data:build -- --sr <sr-legacy-dir> --foundation <foundation-dir> --out src/data/foods.json
npm run data:verify -- src/data/foods.json
```

## Develop

```bash
npm install
npm run dev       # the site at http://localhost:5173/breakfast-equation/
npm test          # site tests
npm run build     # type check and build
npx oxlint        # lint

cd worker
npm install
npm test          # Worker tests
npm run typecheck
```

## Where things are

- `src/engine`: parsing, matching, unit conversion and scoring
- `src/components`: the screens
- `src/data`: the bundled USDA data and the shortlist of common foods
- `worker/`: the optional Cloudflare Worker
- `scripts/`: the USDA data build
- `docs/superpowers/specs` and `docs/superpowers/plans`: design docs and implementation plans

## Contributing

Found a wrong number, or want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Himani Shah. Not medical advice.

The MIT license covers the project's own code. The bundled Fredoka and Inter fonts are under the SIL Open Font License 1.1.
