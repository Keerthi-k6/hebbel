# Phase 2 go-live runbook

How the owner publishes the entire working v1 (D-096): the real API Worker with its D1 database, the real judge and the real daily content, hosted on the owner's personal accounts, at a private URL. The static demo build is not published.

Split of work:

- The owner runs every login, secret, deploy, spend and cloud-resource step, in their own terminal (CLAUDE.md human gates, D-066 safety floors). No agent deploys, buys or registers anything.
- Agents prepare the config, the tests and the content tooling, and verify the pipeline. That work is queued as tasks P1-113 to P1-118 (below). The queue session runs and merges them; none of them deploys.

Until this runbook is finished, the local game at http://localhost:4321 stays the playable v1.

## Hosting recommendation (the split)

- The source stays in the private repository. It is never published.
- Go-live runs on one origin: the Cloudflare Worker serves both the built site (static assets) and the API. The browser client calls the API at the relative `/api/v1` with same-origin credentials (`app/web/src/game/api/client.ts`), so one origin needs no CORS headers and no code change. ADR-004 already names one deploy tool for both.
- The private URL is the Worker's `workers.dev` address, in the form `https://<worker-name>.<account-subdomain>.workers.dev` (placeholder until the owner creates the account). It is unlisted, not access-protected: anyone who learns it can play. If the owner wants a real gate before launch, Cloudflare Access is the option — an owner decision, not part of this runbook.
- The public front end — a public repo named `hebbel` holding only built files, never the source (D-096) — is the go-public step, not the go-live step. It needs one code change first: the API base becomes an absolute URL and the Worker sends CORS headers. That is a follow-up task, proposed when the owner says the site is public.
- A custom domain and `PUBLIC_SITE_INDEXABLE=true` wait for the same decision. Until then the site is `noindex` and `robots.txt` disallows everything.

## Agent-prepared items (tasks, run by the queue session first)

Do not deploy before all six are merged.

| Task | One line |
|---|---|
| P1-113 | Production environment in `app/api/wrangler.toml` (Groq chain, assets, D1 placeholder, no dev flags), validated by tests, plus the share-image route mount (D-050). No deploy. |
| P1-114 | A test that fails if the dev stub judge (`JUDGE_MODE dev-stub`) can be enabled outside the local dev script (D-067b, D-048 Q4). |
| P1-115 | The content pipeline proven ready on a fixture dry run, every gate shown to fail closed, and the owner's content steps documented. |
| P1-116 | The golden-label review prepared (the open label questions listed for the owner) and a fixture-chain eval baseline committed. |
| P1-117 | The production web build checked: builds for the Worker's assets, private-URL behaviour, no demo flag, no fixture answers in the bundle. |
| P1-118 | The fixture day can never be served as today in production when a day fails to publish (D-029). |

## Owner steps

Run in the owner's own terminal, in order. Commands are exact where they are known; `<angle brackets>` mark account-specific values. Run from `app/api` unless noted.

### 1. Create the accounts

A personal Cloudflare account and a personal Groq account (console.groq.com, free tier). Personal accounts only, nothing on employer systems (D-096). No payment method is needed for the free tiers; if a plan asks for one, that is a billing decision and stays with the owner.

### 2. Log in to Wrangler

```
cd app/api && npx wrangler login
```

Opens a browser and writes the owner's own Wrangler config outside the repository. That is fine for an owner step; agents never run it.

### 3. Create the D1 database

```
npx wrangler d1 create hebbel
```

Copy the `database_id` from the output into the `database_id` line marked `PLACEHOLDER` in the production environment block of `app/api/wrangler.toml`, and commit that line on `dev`. The id is not a secret; it may live in the repository.

### 4. Apply the migrations (remote)

```
TMPDIR=.cache/tmp WRANGLER_SEND_METRICS=false WRANGLER_LOG_PATH=.cache/wrangler/logs XDG_CONFIG_HOME=.cache/wrangler/xdg-config XDG_CACHE_HOME=.cache/wrangler/xdg-cache XDG_STATE_HOME=.cache/wrangler/xdg-state npx wrangler d1 migrations apply hebbel --remote --env production
```

The environment prefixes keep Wrangler's logs and caches inside the repository (ADR-011).

### 5. Set the Worker secrets (hidden prompts, never in the repository)

```
npx wrangler secret put GROQ_API_KEY --env production
npx wrangler secret put SESSION_SALT_SEED --env production
```

- `GROQ_API_KEY`: paste the Groq key. The input is hidden. The key never enters the repository, a log, a commit or an agent context.
- `SESSION_SALT_SEED`: paste a fresh random value, for example the output of `openssl rand -hex 32`. The committed `local-dev-only-seed` never reaches production.

### 6. Run the content pipeline (the key lives in the owner's shell only)

```
export GROQ_API_KEY=<the key>        # owner's shell only, never committed
cd app
npm run content:generate -w @hebbel/tool-content -- --from <yyyy-mm-dd> --days 14
npm run content:verify
```

Spot-check the staged days in `content/staging/days/` (estimate: about 30 minutes for 14 days), then publish each approved day and bank them:

```
npm run content:publish -w @hebbel/tool-content -- <yyyy-mm-dd> --approved-by <owner name>
npm run content:bank
npm run content:build -w @hebbel/api
```

The `-w @hebbel/tool-content --` form matters for generate and publish: the root `content:*` aliases call the workspace script through a second `npm run`, which swallows flags unless they follow a `--` (found in the P1-115 dry run; see `ops/content-readiness.md`). The aliases now end with `--` themselves, so the short forms work too; this form is kept because it never depended on that fix.

`content:build` bundles the published days into the Worker. For go-live the Worker reads bundled days (`CONTENT_SOURCE=bundled`); loading days into D1 is a later follow-up (ADR-005).

### 7. Review the golden labels and run the live eval (before the first live day)

Read `ops/golden-label-review.md` (written by P1-116) and settle the open label questions. Then, with `GROQ_API_KEY` still exported in the owner's shell:

```
npm run eval -- --chain groq:<model id>
```

The gate must pass before the first live day. The report lands in `ops/eval/`. The model id should match the `JUDGE_CHAIN` value in the production config; if the review picks a different model, change that line on `dev` before step 9.

### 8. Build the site for the private URL

```
PUBLIC_SITE_URL=https://<worker-name>.<account-subdomain>.workers.dev npm run build -w @hebbel/web
```

Leave `PUBLIC_SITE_INDEXABLE` unset: the site stays `noindex` and `robots.txt` disallows everything. Do not set `PUBLIC_STATIC_DEMO`; the demo build is not published (D-096).

### 9. Deploy

```
cd app/api && npx wrangler deploy --env production
```

Note the printed URL. If the URL differs from the one used in step 8, rebuild with the real URL and deploy again.

### 10. Switch the dev stub off for local play too (D-048 Q4)

Now that a key exists, remove `--var JUDGE_MODE:dev-stub` from the `dev` script in `app/api/package.json`. Ask the queue session for this one-line change, or edit it yourself. The P1-114 test keeps guarding it.

### 11. Smoke checks

```
curl -s https://<url>/health
curl -s https://<url>/api/v1/day/today | head -c 400
```

The day response shows prompts only, never answers. Open the URL in a desktop browser and play one round. Lighthouse is optional at this point (D-050); it matters more when the site goes public.

### 12. The Phase 2 exit check on a phone

Open the private URL on a phone and play a full day, all seven prompts. Then look at the Cloudflare dashboard (requests, errors) and the Groq console (usage). The exit criterion (`docs/11-build-phases.md`): the owner opens the private URL on a phone, plays a day, and the cost and error dashboards show it. Record the result in `ops/decisions.md`.

## Pre-deploy items that still need an owner call

Each is on the Phase 1 exit list (D-029). Fix before going public, or accept in writing for the private launch:

- Rate limits live in memory per Worker isolate. Fine for a private URL with a handful of players; not fine once the URL is shared.
- Retention covers only the `submissions` table; deleting older rows is a manual query the owner runs.
- The base64 bundled day file (`app/api/src/content/bundled.generated.ts`) is not decoded by the leak checks.
- Control and bidi characters in report notes are not cleaned yet.
- The `workers.dev` URL is unlisted, not protected (see the hosting section).

## What is deliberately not in this runbook

- Going public: the `hebbel` Pages repo with built files, the custom domain, `PUBLIC_SITE_INDEXABLE=true`, the absolute-API-base and CORS change. Each is a later owner decision.
- D1 content loading (ADR-005 Phase 2 onwards), scheduled content (Phase 3), accounts and friends (Phase 4), soft launch (Phase 6).

## Safety floors (unchanged)

Personal accounts only. No employer systems. The Groq key is typed at a hidden prompt or exported in the owner's shell; it never enters the repository, a log, a commit or an agent context. Agents never deploy, never touch billing, never merge or push `main`. The judge says "no signal. try again" when unsure, never an unfair zero.
