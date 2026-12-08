# Loading the food data (HIM-205)

Short design. Approach picked by Himani on 2026-12-07.

## Why

`src/data/foods.json` (8,291 USDA foods) is on main, but nothing loads it yet. M3's matcher needs it. It is 3.4 MB raw and 501 kB gzipped, so it must not slow down the first page for people who never analyze a recipe.

## Goals

- One function M3 can call: `loadFoods(): Promise<Food[]>`, returning the USDA foods plus `label-foods.json`.
- The first page download stays the size it is today.
- Calling it twice downloads once.
- After a failed download (offline, flaky network), the next call tries again instead of returning the same failure forever. (in some browsers only a page reload helps; see "Note for M3")

## Non-goals

- The "loading foods" and error states in the UI. Those belong to M3, which owns the screen that calls the loader.
- Retrying automatically. The caller decides when to try again (for example a "Try again" button), which keeps the loader simple.
- Changing what is in `foods.json`.

## Approaches

Measured with a production build on main at deb6325:

| Option | Main JS | Food data |
|---|---|---|
| Bundle it with a static import | 3,636 kB (608 kB gzip) | in the main file |
| **Dynamic import (picked)** | **227 kB (72 kB gzip), same as today** | **own file, 3,411 kB (537 kB gzip), loaded on demand** |
| Copy to `public/` and `fetch` it | 227 kB | about the same, plus our own fetch, cache and cache-busting code |

The dynamic import wins because the build tool already splits the file out, names it by content hash (so browsers cache it and pick up each data refresh), and keeps the TypeScript types, with no custom fetch code.

## Design

- `src/data/load-foods.ts` exports `loadFoods()` and `createFoodLoader(load)`.
- `createFoodLoader(load: () => Promise<Food[]>)` keeps the pending promise. Every call returns it. If it rejects, the loader forgets it, so the next call runs `load` again.
- `loadFoods` is `createFoodLoader` with a `load` that runs `import('./foods.json')` and `import('./label-foods.json')` together and concatenates them, USDA foods first.
- A test fails if any file under `src/` other than the loader imports `foods.json` statically, since one stray static import would put the whole file back in the first download.

## Left to the builder

- Test names and file layout inside `src/data/`.
- Whether `label-foods.json` is imported dynamically or statically (it is small); dynamic keeps both sources in one place.

## Note for M3

A retry doesn't always help. Two cases:

- If a deploy happens while someone has the page open, their old page may ask for a data file name that no longer exists.
- Browsers without the [whatwg/html#10327](https://github.com/whatwg/html/pull/10327) change (Chrome before 156, Firefox before 155, Safari until it ships its fix) remember a failed module import and reject the retry without downloading again, even once the network is back.

Reloading the page fixes both, in every browser. So M3's error state should offer both "Try again" and "Reload the page" from the start.
