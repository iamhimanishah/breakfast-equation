# M5: Cloudflare Worker for AI help and brand search

Status: approved by Himani on 2026-12-08. Linear: HIM-197. A builder check read it first; its questions and the answers are folded in below.

## Why

The rules parser and the bundled USDA data handle most breakfast recipes. Two kinds of line still fail:

- **Vague amounts.** "juice of half a lemon" and "splash of oat milk" come back as "No amount given" and are left out.
- **Brand products.** "1 scoop Optimum Nutrition Gold Standard whey" matches *Whey, acid, fluid* (a cheese by-product), and "1 Chobani vanilla greek yogurt cup" matches generic Greek yogurt. Both are only flagged "low".

M5 adds help for exactly those lines, without putting the OpenAI or USDA keys in the site, and without surprise bills.

## What the person sees (decided)

The person decides what gets sent (Himani, 2026-12-08: "Person clicks"). Nothing is called automatically.

On the confirm screen:

- **Ask AI** appears on a line that needs a look (no match, check the amount, needs a unit, or a low or medium confidence match) and on a line left out because it had no amount ("juice of half a lemon" is not counted today, so its flag alone would hide the button). It sends that one line's raw text and gets back an amount, a unit and the food words. The site then runs its normal unit conversion and matcher on those, so **the AI never supplies a nutrition number on this path**. The line keeps a note of each AI assumption ("AI read 'juice of half a lemon' as 1 tbsp lemon juice"), shown on the confirm screen and in the results' assumptions.
- **Search brands** appears in the "Pick a food" panel. It searches USDA Branded Foods for the panel's query and lists results with brand, name and serving size. Picking one sets the line's food, like any other pick. If the line has no unit (a count, like "1 Chobani vanilla greek yogurt cup") and the brand result has a label serving, the unit becomes that serving, with the note "1 counted as one label serving (150 g)".
- **AI estimate.** If USDA Branded returns nothing, the panel offers "Estimate with AI". Its numbers are shown with a disclaimer ("AI estimate, not from USDA or a label: check the package") on the confirm screen, in the ingredient table and in the assumptions. The results hero shows a warning when any counted line uses an estimate, like the existing incomplete warning. This is the flagged fallback CLAUDE.md allows.
- A one-line note near the buttons says what leaves the browser (Himani, 2026-12-08: "Hashed keys, honest note"): "Sends only this line to OpenAI or USDA. This site doesn't save it; OpenAI handles it under its own data policy."
- If the Worker is unavailable, rate-limited or out of today's budget, the button shows a plain message ("AI help is paused until tomorrow. You can still pick a food or enter values by hand.") and the rest of the screen keeps working.

Text sketch of a flagged line:

```
juice of half a lemon      Not counted: no amount given
[Pick a food] [Enter values by hand] [Ask AI]
Sends only this line to OpenAI or USDA. This site doesn't save it; OpenAI handles it under its own data policy.
```

## Goals

- Two Worker endpoints, `POST /parse` and `POST /branded`, holding the keys as Cloudflare secrets.
- Brand results come from USDA Branded Foods with their label values per 100 g and the label serving as a portion.
- An AI estimate only when USDA has nothing, always flagged.
- Spend is bounded: per-visitor limits, a site-wide daily cap on AI calls, and caching.
- The site works fully with no Worker (forks, self-hosters, outages): with no Worker address set at build time, the buttons don't render.
- A step-by-step deploy guide Himani follows herself, pasting the keys into Cloudflare.

## Non-goals

- No automatic AI calls, and no sending the whole recipe (Himani chose "Person clicks").
- No user accounts, no storing recipe text, no logging of line contents.
- No Cloudflare Turnstile bot check for now (option B, deferred until abuse shows up).
- No change to the rules parser or the bundled data.
- README rewrite and launch are M6.

## Anti-goals

- An AI number that looks like a USDA number.
- A key in the client bundle, the repo or the logs.
- A bill Himani didn't expect.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | Worker in this repo (`worker/`), plain TypeScript, per-visitor limit, site-wide daily cap, one-day cache | One repo and one review flow; scripted abuse can use up the day's cap, which pauses AI help until the next day |
| B | A plus Cloudflare Turnstile | Strongest protection for the key; extra setup, a third-party script on the page, occasional visible challenge |
| C | Worker in its own repo | Separate deploys; two repos, copied types, two review flows |

Himani picked A on 2026-12-08.

## Constraints and facts

- Cloudflare's Workers rate limiting binding is GA, but its window is only 10 or 60 seconds, so it covers per-visitor limits and not a daily cap.
- USDA FoodData Central allows 1,000 requests per hour per IP with a key, and blocks the key for an hour if exceeded. All brand searches leave through the Worker with one key, so caching and a global hourly limit matter.
- OpenAI Structured Outputs (`response_format` with a strict JSON schema) keeps the AI's reply in a fixed shape.
- CLAUDE.md: every number cites a source (bundled USDA, USDA Branded, or a label); LLM estimates only as a flagged fallback with a disclaimer; no keys in the client bundle; no em dashes in project files.

## Design

### Worker (`worker/`)

- Plain TypeScript, no web framework, configured with `wrangler.jsonc`. Its own `package.json` so the site's dependencies stay unchanged.
- **CORS.** Allow only origins in the `ALLOWED_ORIGINS` variable (the Pages origin `https://iamhimanishah.github.io`; `http://localhost:5173` only in local dev config). CORS stops other websites from calling it in a browser, not scripts; the limits below handle scripts.
- **Input limits.** `POST` with a JSON body only. `/parse`: `line` up to 200 characters. `/branded`: `query` up to 100 characters, plus `mode: "search" | "estimate"`. Anything else is a 400 with a plain message.
- **Per-visitor limit** (rate limiting binding, keyed by `CF-Connecting-IP`): 10 calls per 60 s for AI calls (`/parse` and estimates), 20 per 60 s for brand searches. Over the limit: 429.
- **Site-wide caps** (one small Durable Object counter): `DAILY_AI_CAP` AI calls per UTC day (default 300) and `HOURLY_USDA_CAP` USDA calls per hour (default 800, under USDA's 1,000). Over a cap: 429 with `{ error: "paused", until }`.
- **Cache.** Responses for `/parse` and `/branded` are cached for 24 hours. The cache key is a SHA-256 hash of the endpoint, mode and normalized text, and the cached body holds no line or query text: the `/parse` reply carries only amount, unit, food words and assumptions written without quoting the line, and the client adds the "AI read '...' as ..." wording itself. A cache hit costs no OpenAI or USDA call and doesn't count toward the caps. The cache lives in a small Durable Object (`ReplyCache`, SQLite storage), not the Cache API, because Cloudflare only promises working Cache API operations on custom domains and the deploy guide uses the default `workers.dev` address. Expired entries are dropped as they are read and in a daily sweep. An estimate's cached body leaves out the product name; the Worker fills in the query after the cache step. The per-visitor limit runs before the cache lookup, so scripted calls can't spend the Durable Object request quota; a cache error counts as a miss, and a cap-counter error fails closed. Only the Worker's logs say whether a reply came from the cache, and the deploy guide's final check looks for a HIT there. Responses don't carry it: a header would let anyone test whether another visitor sent a given line (CodeRabbit, PR #21). Parse keys keep their case, since the site reads "T" as tablespoon and "t" as teaspoon. A parse reply whose food words contain the whole line is served but not cached, so the line itself never sits in the cache. Cached brand search replies hold USDA's own product descriptions, which can contain the search words; that is public USDA data, not the visitor's text.
- **Timeouts.** 10 s for OpenAI, 8 s for USDA; failures return 502 with a plain message.
- **Secrets.** `OPENAI_API_KEY` and `FDC_API_KEY` as Cloudflare secrets. `OPENAI_MODEL` is a plain variable, set to OpenAI's current mini model, so it can change without code. A gitignored `.dev.vars` holds keys for local runs.
- **Logs** contain only the endpoint, status and timing, never the line or query text.

### `POST /parse`

Request `{ line: string }`. The Worker sends the line to OpenAI with a strict schema and a system prompt that treats the line as ingredient text only. Response:

```
{ amount: number | null, unit: string, food: string, notes: string[], assumptions: string[] }
```

`unit` uses the units the site's converter already knows, or "" for a count. The client re-runs `withAmount` and the matcher on `food`, then shows the line with its new flag. If the matcher's pick is still low confidence, the line stays flagged for the person.

### `POST /branded`

- `mode: "search"`: calls USDA FDC search with `dataType: Branded`, page size 8. Each result maps to a `Food` with `source: "label"` (the same source the two hand-kept label foods use), the USDA `fdcId`, brand, name, `per100g` from the label nutrients mapped with the same nutrient-number table as the data build (`NBR_TO_KEY` in `scripts/build-usda.ts`, moved to a shared module so both use one table), and one portion from the label serving (`{ label: "container", grams: 150 }`, the label without an amount, as `toGrams` expects).
- **Drinks sold by volume** (Himani, 2026-12-08: "Include, flag 1 ml = 1 g"). When USDA gives the serving in ml, its values are per 100 ml. The result is kept, with those values used as per 100 g, an `ml` portion of 1 g per ml (and the label serving as a portion, its ml read as grams), and a match note on the food: "label values are per 100 ml; counted as 1 ml = 1 g". The note shows on the confirm screen and in the results' assumptions.
- `mode: "estimate"`: only offered after a search came back empty. OpenAI returns `per100g` for the site's 17 nutrients (null where unknown), one portion if the product has an obvious serving, and its assumptions. It maps to a `Food` with a new `source: "estimate"` and a negative `fdcId`.

### Site

- `Food.source` gains `"estimate"`. Everywhere a source is shown, an estimate reads "AI estimate" with the disclaimer, and it never gets a USDA link.
- The Worker address comes from `VITE_WORKER_URL` at build time; `deploy.yml` passes it from a GitHub repository variable. Unset means no buttons.
- A small client module (`src/worker-client.ts`) calls the two endpoints, with a 12 s timeout, and turns 429 and 5xx into the plain messages above.

### Tests

- Worker: unit tests for validation, CORS, the cap counter, USDA result mapping and response shaping, with OpenAI and USDA mocked. No live calls in tests or CI.
- **Fixture.** Agent sessions can't reach USDA or OpenAI. A hand-run GitHub Action fetches one real Branded search (for example "Chobani vanilla greek" and one oat milk) with USDA's public `DEMO_KEY`, so it needs no secret, and opens a PR with the saved JSON, like the existing data Action. The mapping tests run against that file.
- **Live checks** (Ask AI and Search brands against the real Worker) can only run after Himani deploys. PRs list them as not tested, and the deploy guide's final check is the acceptance test.
- Site: tests for applying a `/parse` reply to a line, and for how an estimate shows up in the results (warning, disclaimer, no USDA link).
- CI runs the Worker's typecheck and tests alongside the site's.

### Deploy guide (`docs/deploy-worker.md`)

Steps Himani follows herself:
1. Create a Cloudflare account.
2. Get an OpenAI key in a project with a monthly budget limit, and a free key from api.data.gov.
3. `npx wrangler login`, then `npx wrangler deploy` from `worker/`.
4. Paste the two keys with `npx wrangler secret put` (or the dashboard).
5. Set the GitHub repository variable `VITE_WORKER_URL` to the Worker's address and re-run the Pages deploy.
6. A short check: Ask AI on "juice of half a lemon" and Search brands on "Chobani".

It also says how to turn AI help off (delete the variable and redeploy) and how to change the caps.

## Left to the builder

- Exact button placement and styling within the confirm screen, following the existing ghost buttons.
- The system prompt wording, as long as it keeps the line as data and the reply in the schema.
- How the Durable Object stores its counters (the SQLite storage type, so it works on the free plan).
- Keeping `worker/` out of the site's `tsc`, Vitest and oxlint runs, with its own config.
- Where the estimate disclaimer sits in the ingredient table, and the wording of estimate notes.
- Whether the Worker tests use plain Vitest with mocked `fetch` or Cloudflare's Vitest pool, preferring the lighter one.
- Splitting the work into PRs (likely: Worker and guide, then the site changes).
