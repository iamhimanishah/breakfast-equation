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

- [USDA FoodData Central](https://fdc.nal.usda.gov/): SR Legacy and Foundation foods are bundled with the site; branded foods are searched on demand.
- Daily targets: NIH Office of Dietary Supplements fact sheets and the National Academies DRIs. The default is 25% of the daily value for women 19 to 50, one breakfast in a four-meal day.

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

## License

[MIT](LICENSE) © 2026 Himani Shah. Not medical advice.
