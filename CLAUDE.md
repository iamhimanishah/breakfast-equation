# breakfast-equation: working rules

- Never push to GitHub or open a PR without Himani's explicit approval in chat.
- Every PR follows `.github/pull_request_template.md`:
  - a link to the Linear issue (project "breakfast-equation", team HIM)
  - a problem statement
  - what changed
  - the testing done, including what was not tested
- Every nutrition number must come from a cited source: bundled USDA FoodData Central data, USDA Branded Foods, or a label. LLM estimates are allowed only as a flagged fallback, with a disclaimer shown to the user.
- No em dashes in any copy or docs.
- Before a PR, run `npm run build` and `npx oxlint`, and check the page in a browser at desktop and mobile widths.
