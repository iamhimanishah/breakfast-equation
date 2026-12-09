# Breakfast Equation

Paste a recipe and see what's really in it: calories, protein, carbs, fat, fiber and 12 micronutrients, per serving, with every number sourced from USDA FoodData Central and every assumption shown.

**Live site:** https://iamhimanishah.github.io/breakfast-equation/

> Status: early development. The themed shell is live; the nutrition engine is next.

## How it will work

1. **Paste** a recipe, one ingredient per line.
2. **Parse.** Rules read the amount, unit and food. Lines the rules can't read go to an LLM, and any assumption it makes is listed.
3. **Confirm.** Check each matched food and gram weight, and edit anything that's off.
4. **Results.** Macros, fiber, 12 micronutrients against daily targets, a per-ingredient breakdown, progress rings and a blueberry mascot that reacts to how balanced the recipe is.

## Data sources

- [USDA FoodData Central](https://fdc.nal.usda.gov/): SR Legacy (April 2018, final) and Foundation Foods (release of 2026-10-29) ship with the site and load when you analyze a recipe; branded foods are searched on demand.
- Daily targets: NIH Office of Dietary Supplements fact sheets and the National Academies DRIs. The default is 25% of the daily value for women 19 to 50, one breakfast in a four-meal day.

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
npm run dev
```

## Roadmap

1. Scaffold, theme and Pages deploy
2. USDA data build, nutrition engine and unit conversion
3. Rule parser and confirm screen
4. Results screen
5. Cloudflare Worker for LLM parsing and branded foods
6. Image card export and launch

## Credits

The winter night background (`public/winter-bg.jpeg`) is used under license. Replace this line with the artist credit and license terms before publishing.

## License

[MIT](LICENSE) © 2026 Himani Shah. Not medical advice.

The MIT license covers the project's own code. Third-party assets such as the background illustration keep their own terms (see Credits).
