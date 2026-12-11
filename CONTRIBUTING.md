# Contributing to Breakfast Equation

Thanks for helping. The most useful thing you can send is a number that looks wrong, with enough detail to check it.

## Report a wrong number

Open an issue with:

- the recipe line as you pasted it, for example `1 cup soy milk`;
- the food the site matched, and its USDA link: on the **Check the ingredients** screen, each line shows the matched food, and its source badge (for example "USDA SR Legacy") opens its FoodData Central page;
- the number that looks wrong, what you expected, and where your number comes from (a USDA page, a label, a paper).

A wrong match ("raw oats" picked oat bran) is as useful as a wrong value. Nutrition values come straight from USDA, so a value that matches USDA but still looks odd is worth reporting too: it may need a note on screen.

## Set up

You need Node 22.12 or later.

```bash
npm install
npm run dev       # http://localhost:5173/breakfast-equation/
npm test
npm run build
npx oxlint
```

The Worker (AI help and brand search) has its own package:

```bash
cd worker
npm install
npm test
npm run typecheck
```

You don't need a Worker, or any key, to work on the site. Without `VITE_WORKER_URL` the AI buttons just don't show.

To work on Ask AI or brand search locally, run the Worker on your machine with your own keys:

1. Copy `worker/.dev.vars.example` to `worker/.dev.vars` and put your keys in it. It is gitignored, and it already allows `http://localhost:5173`.
2. In `worker/`, run `npm run dev`. The Worker starts at `http://localhost:8787`.
3. In the repo folder, run `VITE_WORKER_URL=http://localhost:8787 npm run dev`.

To deploy a Worker for a live site, see [docs/deploy-worker.md](docs/deploy-worker.md).

## House rules

- **Every number cites a source:** USDA FoodData Central (SR Legacy, Foundation or Branded), a label the person entered, or a published target. An AI estimate is allowed only as a fallback, flagged as an estimate wherever it shows, with a note to check the package.
- **No keys in the site.** OpenAI and USDA keys live only in the Cloudflare Worker, as secrets.
- **Show the assumption.** If the code has to guess (a gram weight, a form of a food, a range), the guess appears in the results' assumptions list.
- **Tests first.** Write the test, watch it fail, then make it pass. Site tests sit next to the code they cover (`*.test.ts`); Worker tests are in `worker/test/`.
- **No em dashes** in copy, docs, code comments or commit messages.
- **Accessible by default.** Text meets WCAG AA contrast, everything works by keyboard, and new screens pass an axe check at desktop and phone widths.

## Pull requests

1. Branch from `main`.
2. Fill in the [PR template](.github/pull_request_template.md): the Linear or GitHub issue, the problem, what changed, and the testing you did, including what you didn't test.
3. Before you open the PR, run `npm run build`, `npx oxlint` and `npm test` (and the Worker tests if you touched `worker/`), and check the page in a browser at desktop and phone widths.
4. Each PR goes through the [review loop](docs/pr-review-loop.md), up to three rounds. A maintainer merges.

## Refreshing the USDA data

See "Refreshing the food data" in the [README](README.md). Data refreshes come in as their own PRs, built by a GitHub Action, so each change shows up line by line.
