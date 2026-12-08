# USDA data Action (short design)

Linear: [HIM-204](https://linear.app/himanishah/issue/HIM-204/add-a-hand-run-github-action-that-builds-foodsjson-from-usda-and-opens). Approved by Himani in chat on 2026-12-03.

- **Intent:** `scripts/build-usda.ts` (PR #5) can build `src/data/foods.json`, but nothing runs it, and agent sessions can't download from fdc.nal.usda.gov. Without the real data, M3's food matching only has the 37 test foods.
- **Goal:** a GitHub Action that Himani runs by hand. It downloads the SR Legacy and Foundation CSVs, builds `foods.json`, checks it, and opens a data PR.
- **Non-goals:** changing what the build script outputs (it only changed to one food per line, so each refresh is a readable line-by-line diff); deciding whether the data is bundled or fetched on demand (HIM-205).
- **Approaches:**
  - **(a) committed data, refreshed by a hand-run Action that opens a PR (picked by Himani)**
  - (b) build the data during every deploy (rejected: a USDA outage would break deploys, and tests couldn't run offline)
  - (c) committed data generated on Himani's Mac (rejected: refreshing would depend on her)
- **Checks before the PR:**
  - `npm run data:verify`, the "second test" from the M2 design: every verified SR Legacy food must be in `foods.json`, with values matching within USDA's display rounding (0.051 or 0.6%, whichever is larger)
  - `npm test`
  - `npm run build`

  PRs opened by the Action's token don't trigger CI, so the Action runs these itself and writes the results into the PR body.
- **Safety:** the URLs are passed through `env`, never interpolated into the shell, and must be `https://fdc.nal.usda.gov/...zip`.
- **Left to the builder:** nothing beyond this.
