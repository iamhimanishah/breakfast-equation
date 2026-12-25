# Deploying the Worker

The Worker lets the site offer two buttons on the confirm screen:
- **Ask AI** reads a vague line like "juice of half a lemon".
- **Search brands** finds a product in USDA Branded Foods.

It keeps the OpenAI and USDA keys on Cloudflare, so they never reach the site or this repo. Without it, the site still works fully; the two buttons just don't show.

You do these steps yourself, because they involve your accounts and keys. It takes about 20 minutes the first time.

## What you need

- A computer with Node.js 22.12 or newer and a copy of this repo (`git clone https://github.com/iamhimanishah/breakfast-equation`).
- A Cloudflare account. The free plan is enough to start. The Worker uses Durable Objects with SQLite storage, which the free plan includes. If Cloudflare ever says a feature needs a paid plan when you deploy, the Workers Paid plan starts at $5 a month.
- An OpenAI API key.
- A free USDA FoodData Central key from api.data.gov.

## 1. Create a Cloudflare account

Sign up at https://dash.cloudflare.com/sign-up. When it asks, choose a `workers.dev` subdomain (for example `himani`). Your Worker's address will be `https://breakfast-equation.<subdomain>.workers.dev`.

## 2. Get the two keys

**OpenAI.**
1. In the OpenAI platform, create a project for this site (for example "breakfast-equation").
2. In that project's settings, set a monthly budget limit, such as $5, and check what OpenAI does when it's reached. The Worker's own daily cap (300 AI calls) is the backstop either way, so a bug or a busy day can't run up a surprise bill.
3. Create an API key in that project and copy it somewhere safe for the next step.

**USDA.** Request a key at https://fdc.nal.usda.gov/api-key-signup (it comes from api.data.gov, by email, within a few minutes). It allows 1,000 requests an hour, and the Worker stays under 800.

Never paste either key into the repo, a GitHub issue or a chat.

## 3. Deploy the Worker

If your site isn't `https://iamhimanishah.github.io`, first set `ALLOWED_ORIGINS` in `worker/wrangler.jsonc` to your site's origin (for example `https://<you>.github.io`, with no path). The Worker refuses calls from any other origin.

The Worker keeps the social app's data in a D1 database and its uploaded files in an R2 bucket. Create both before the first deploy, or the deploy fails.

1. From the repo folder, install and sign in. `wrangler login` opens your browser to connect Wrangler to your Cloudflare account.

   ```sh
   cd worker
   npm ci
   npx wrangler login
   ```

2. Create the database:

   ```sh
   npx wrangler d1 create breakfast-equation
   ```

3. It prints a `database_id`. Paste it into `worker/wrangler.jsonc`, in place of the zeros under `d1_databases`. If Wrangler offers to add the database to the file for you, say no, so it isn't listed twice.
4. Create the tables:

   ```sh
   npx wrangler d1 migrations apply breakfast-equation --remote
   ```

   Run this again whenever a new file appears in `worker/migrations`.
5. Create the file storage bucket:

   ```sh
   npx wrangler r2 bucket create breakfast-equation-media
   ```

   If Wrangler says R2 isn't enabled, turn it on in the Cloudflare dashboard under **R2**, then run the command again.
6. Set the owner's email, which may sign up without an invite. It's a secret, so it stays out of this public repo. Run this and type your Google account email when asked. If Wrangler asks whether to create the Worker, say yes.

   ```sh
   npx wrangler secret put OWNER_EMAIL
   ```

7. Deploy. Wrangler prints the Worker's address at the end. Copy it; you need it in step 5.

   ```sh
   npx wrangler deploy
   ```

## 4. Add the keys to Cloudflare

Still in the `worker` folder, run each line and paste the key when asked:

```sh
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put FDC_API_KEY
```

Wrangler sends each key straight to Cloudflare as an encrypted secret. They are not saved in any file.

## 5. Point the site at the Worker

1. On GitHub, open the repo's **Settings**, then **Secrets and variables**, then **Actions**, then the **Variables** tab.
2. Add a repository variable named `VITE_WORKER_URL` whose value is the Worker's address from step 3, for example `https://breakfast-equation.himani.workers.dev`. It's a variable, not a secret: the address isn't private, and it goes into the site.
3. Open the **Actions** tab, choose **Deploy to GitHub Pages** and click **Run workflow**.

## 6. Check it works

On the live site, paste this recipe and click **Check ingredients**:

```
40 g rolled oats
juice of half a lemon
1 Chobani vanilla greek yogurt cup
```

(The oats line comes first because the site reads a first line with no amount as the recipe's title.)

- On "juice of half a lemon", click **Ask AI**. The line should get an amount and a food, with a note saying what the AI assumed.
- On the yogurt line, click **Change food**, then **Search brands**. You should see Chobani results with their serving size.
- Check that repeats come from the cache:
  1. In the `worker` folder, run `npx wrangler tail` and leave it open.
  2. On the site, reload, paste the recipe again, and click **Ask AI** on the lemon line again.
  3. The new log line should show `"cache":"HIT"`. Visitors' browsers aren't told; only the logs say whether a reply came from the cache.

If a button says AI help isn't available, run `npx wrangler tail` in the `worker` folder and try again. It shows each request's endpoint, status and, for a failure, why (for example "UpstreamError: OpenAI answered 401" for a wrong key). It never shows the recipe text.

## Sign-in for the social app

The social app signs people in with Google. You need a Google OAuth client for that.

1. In Google Cloud Console (https://console.cloud.google.com), pick or create a project, then open **APIs & Services**, then **Credentials**.
2. If it asks, set up the OAuth consent screen first (app name, your email, External).
3. Click **Create credentials**, then **OAuth client ID**, and choose **Web application**.
4. Under **Authorized JavaScript origins**, add the site's origin (for example `https://iamhimanishah.github.io`, no path) and `http://localhost:5173` for local work.
5. Copy the client ID (it ends in `.apps.googleusercontent.com`) and put it in `GOOGLE_CLIENT_ID` under `vars` in `worker/wrangler.jsonc`. Then, in the `worker` folder, run `npx wrangler deploy` so the Worker uses it. It isn't a secret: the site shows it to Google anyway.
6. Give the site the same client ID. On GitHub, open **Settings**, then **Secrets and variables**, then **Actions**, then the **Variables** tab, and add a repository variable named `VITE_GOOGLE_CLIENT_ID` with the client ID as its value. For local work, put `VITE_GOOGLE_CLIENT_ID=<client ID>` in a `.env.local` file in the repo folder (it's gitignored). Without it, the sign-in screen says Google sign-in isn't set up for this build.

**Turning the social app on.** The repository variable `VITE_SOCIAL_APP` picks what the site shows: `on` for the social app, `off` (or unset) for today's tool. Local `npm run dev` shows the social app unless `.env.local` sets `VITE_SOCIAL_APP=off`. Leave the GitHub variable unset until switch-over, then set it to `on` and run the **Deploy to GitHub Pages** workflow again.

Real Google sign-in from the live site waits for the custom domain (phase S7). Until the site and the Worker share one domain, the browser won't send the Worker's sign-in cookie from a `github.io` page to a `workers.dev` address.

**Local work.** First set up the local database. In the `worker` folder, run this, and again whenever a new file appears in `worker/migrations`:

```sh
npx wrangler d1 migrations apply DB --local
```

Then create `worker/.dev.vars` (it's gitignored) with these lines, next to the ones from `.dev.vars.example`:

```
DEV_AUTH=on
OWNER_EMAIL=<your email>
```

`DEV_AUTH=on` turns on `POST /api/dev-session`, which signs you in by email with no Google token. It only answers on `localhost` or `127.0.0.1`. Never set `DEV_AUTH` in `wrangler.jsonc` or on Cloudflare.

Local sign-in also needs `VITE_WORKER_URL=http://localhost:8787` in `.env.local` at the repo root.

## Changing things later

- **Caps.** Edit `DAILY_AI_CAP` (AI calls per day, default 300), `DAILY_AI_PER_USER` (AI breakdowns per person per UTC day, default 10; `"0"` turns them off) or `HOURLY_USDA_CAP` (brand searches per hour, default 800) under `vars` in `worker/wrangler.jsonc`, then run `npx wrangler deploy` again. Changes made in the Cloudflare dashboard are overwritten by the next deploy.
- **AI model.** `OPENAI_MODEL` in the same file. It's set to OpenAI's most efficient current model; change it and redeploy. Pick a reasoning model, since every call asks for low reasoning effort and other models may refuse that. If calls start failing with "OpenAI sent an empty reply", the model ran out of room: raise `max_completion_tokens` in `worker/src/openai.ts`.
- **A new key.** Run `npx wrangler secret put` again with the same name.
- **Turn AI help off.** Delete the `VITE_WORKER_URL` variable on GitHub and re-run **Deploy to GitHub Pages**; the buttons disappear. To remove the Worker entirely, also run `npx wrangler delete` in the `worker` folder.

## What the limits mean for visitors

- **"Too many requests. Try again in a minute."** One visitor made more than 10 AI calls or 20 brand searches in a minute.
- **"AI help is paused until tomorrow."** The site used all of today's AI calls (UTC day).
- **"Brand search is paused for the rest of this hour."** The site used this hour's brand searches.

In each case, the rest of the confirm screen keeps working: people can still pick a food or enter values by hand.
