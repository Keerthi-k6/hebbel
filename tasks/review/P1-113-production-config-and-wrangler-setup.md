---
id: P1-113
title: Production environment config and wrangler production setup (files and validation only, no deploy)
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L2
depends_on: []
turn_budget: 50
---

## Goal

A production environment in `app/api/wrangler.toml` that the owner can deploy with one command (`npx wrangler deploy --env production`, playbook/go-live.md step 9), validated by tests. No deploy, no login, no account access, no network call to Cloudflare. The owner-only steps (account, D1 creation, secrets, deploy) are in the runbook and are out of scope here.

## Read first

- `playbook/go-live.md` (the whole runbook; this task prepares steps 3, 4, 8 and 9)
- `ops/decisions.md`: D-029 (the pre-deploy items, the bank table), D-048 (Q4: the dev stub), D-050 (the share-image route mount), D-067b, D-096 (the go-live direction)
- `docs/architecture/adr/004-api-and-hosting.md`, `docs/architecture/adr/005-data-and-cache.md`, `docs/architecture/adr/006-judge-chain.md`
- `app/api/wrangler.toml`, `app/api/package.json` (the dev script, read only), `app/api/src/env.ts`, `app/api/src/devstub.ts`, `app/api/src/og/handler.ts`
- `app/packages/contracts/src/config.ts` (the frozen config schema; read only)

## Allowed files

- `app/api/wrangler.toml`
- `app/api/src/config.test.ts` (new: parses and validates wrangler.toml)
- `app/api/src/env.ts` (only if the production assets binding needs a type)
- `app/api/src/app.ts` (only the one share-image route mount line, D-050)
- `app/api/src/app.test.ts` (only the mount's test)

## Acceptance criteria

- `app/api/wrangler.toml` gains a production environment block (`[env.production]`) with:
  - `JUDGE_CHAIN` naming the Groq provider and a model, with a comment saying the model is settled by the owner's golden review (P1-116, runbook step 7) and must match the eval run.
  - No `JUDGE_MODE` anywhere in the file, no `fixture` chain in production, no `SESSION_SALT_SEED` and no `GROQ_API_KEY` as vars (both are Worker secrets, runbook step 5).
  - `CONTENT_SOURCE = "bundled"` (published days are bundled at deploy time; D1 loading is out of scope).
  - The D1 binding with `database_id` marked `PLACEHOLDER` for the owner to fill (runbook step 3), and `migrations_dir` set.
  - A static assets config pointing at the built site (`../web/dist` from `app/api`), so the Worker serves the site and the API on one origin. `/api/v1`, `/health` and `/og` fall through to the Worker because no asset matches them; a comment records the resulting private URL form (`https://<worker-name>.<account-subdomain>.workers.dev`).
- The production worker name is recorded in a comment, and the runbook's URL placeholder matches it.
- The share-image route is mounted (D-050): `app.route("/", createOgApp())` in `app/api/src/app.ts`, with its existing tests still passing. SVG stays; PNG needs a rasteriser dependency, which is an owner gate (D-066) and out of scope.
- `app/api/src/config.test.ts` parses `wrangler.toml` and fails when: the production block contains `JUDGE_MODE`; the production `JUDGE_CHAIN` names `fixture`; `SESSION_SALT_SEED` or `GROQ_API_KEY` appears as a var; the assets directory does not point at the web build output; the D1 binding or `migrations_dir` is missing. Failure paths: plant each of these once and the test fails.
- No environment variable is added to the frozen config schema (`app/packages/contracts/src/config.ts` is not in the allowed files). If one is truly needed, write `ops/reviews/contract-change-<n>.md` and stop at L0.
- No deploy, no `wrangler login`, no command that talks to Cloudflare. A `wrangler deploy --env production --dry-run --outdir .cache/tmp` (with the in-repo environment settings from the `db:migrate` script) may be run to validate the config; it writes only inside `app/api/.cache`.

## Checks

- `cd app && npm run test -- api/src/config.test.ts api/src/app.test.ts`
- `cd app && npm run ci`

## Out of scope

- Every owner-only step in the runbook: the Cloudflare and Groq accounts, `wrangler login`, creating the D1 database, filling the real `database_id`, setting secrets, the remote migrations, the content run, the deploy itself.
- The dev-stub test extension (P1-114), the web build check (P1-117), the fixture-day guard (P1-118), D1 content loading, PNG share images, CORS and an absolute API base (the go-public follow-up).
