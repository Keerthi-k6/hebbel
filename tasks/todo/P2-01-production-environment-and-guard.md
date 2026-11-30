---
id: P2-01
title: Production wrangler environment and config guard
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 50
---

## Goal

Give the Worker a production environment that cannot carry the dev stub, the fixture judge or the dev seed, and a test and a runtime guard that fail when it does. No secret goes in any file. No agent deploys: the owner runs `playbook/go-live.md`. Builder: the api builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 4, 5, 7, 13)
- `app/api/wrangler.toml`, `app/api/package.json`, `app/api/RUNBOOK.md`
- `app/api/src/devstub.ts` (`devStubEnabled` reads the raw env), `app/api/src/env.ts`, `app/api/src/app.ts` (the first middleware)
- `docs/architecture/adr/004-api-and-hosting.md`, `docs/architecture/adr/006-judge-chain.md`, `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`
- `tasks/todo/P1-18-phase-1-exit.md` (D-029 and D-048 bullets)

## Allowed files

- `app/api/wrangler.toml`
- `app/api/package.json`
- `app/api/RUNBOOK.md`
- `app/api/src/prodguard.ts` (new), `app/api/src/prodguard.test.ts` (new)
- `app/api/src/app.ts`, `app/api/src/app.test.ts`
- `app/api/scripts/predeploy-check.mjs` (new), `app/api/scripts/predeploy-check.test.ts` (new)

If another file is needed (for example the frozen config contract), stop and say so. Do not add `ENVIRONMENT` to `WorkerConfig`: read it from the raw env, as `devStubEnabled` does.

## Acceptance criteria

1. `wrangler.toml` gains an `[env.production]` block that repeats everything environments do not inherit: `name = "play"` (D-099), `workers_dev = true`, `preview_urls = false`, its own `[[env.production.d1_databases]]` (binding `DB`, database name `hebbel`, `database_id = "REPLACE_WITH_D1_ID"`, `migrations_dir = "migrations"`) and an `[env.production.vars]` table with every setting from the top-level `[vars]`, plus `ENVIRONMENT = "production"` and `JUDGE_CHAIN = "groq:openai/gpt-oss-20b"` (a proposal pending the owner's model choice; keep the model name in one place). It never contains `SESSION_SALT_SEED`, `GROQ_API_KEY` or `JUDGE_MODE`.
2. The top level sets `workers_dev = false` and keeps the all-zero placeholder database id, so a plain `wrangler deploy` without `--env production` publishes nothing and fails. Add a comment saying so. Verify the key names (`preview_urls`, `workers_dev`) against `npx wrangler deploy --help` and the wrangler 4.169 docs; if `preview_urls` is not supported, stop and report.
3. `src/prodguard.ts` exports `productionConfigProblems(env: object): string[]`, reading the raw env. When `ENVIRONMENT === "production"` it returns a problem for each of: `JUDGE_MODE` present with any value; `JUDGE_CHAIN` naming `fixture`; `SESSION_SALT_SEED` equal to `local-dev-only-seed` or shorter than 32 characters; `GROQ_API_KEY` missing or empty; `CONTENT_SOURCE` other than `bundled`. Otherwise it returns `[]`. Problem texts name the field and never the value.
4. In `app.ts` the first middleware calls it and, when the list is not empty, logs the problem names only (no values) and returns the existing `500 internal` "The service is not configured." for every route, including `/api/v1/health`.
5. Tests (`prodguard.test.ts`, `app.test.ts`): each rule above fails closed with `ENVIRONMENT=production`; a clean production env passes; with no `ENVIRONMENT` the local dev behaviour is unchanged (existing tests stay green); a production request carrying `JUDGE_MODE: "dev-stub"` gets 500 on `/api/v1/health` and `/api/v1/answer`.
6. A file test (reads `wrangler.toml` and `package.json` as text, no new packages) fails when: any `package.json` script other than `dev` contains `dev-stub` or `JUDGE_MODE`; `wrangler.toml` contains the string `JUDGE_MODE`; the production block contains `fixture`, `local-dev-only-seed`, `SESSION_SALT_SEED`, `GROQ_API_KEY`, or a `JUDGE_CHAIN` without `groq:`; the production block lacks `preview_urls = false`; the production block's vars differ in key set from the top-level `[vars]` (apart from the added `ENVIRONMENT`; `JUDGE_CHAIN` already exists at the top level).
7. `scripts/predeploy-check.mjs` and `npm run predeploy:check` in `package.json` (no XDG or cache redirects in this script, because it must not touch wrangler login state) exit non-zero when: the production `database_id` is the zero UUID or `REPLACE_WITH_D1_ID`; `content:check` would fail (stale bundle); the bundle has no published day dated today or later; or any rule in criterion 6 fails. It prints the number of future bundled days and warns when fewer than five. Its core is a pure function with unit tests including each failure path.
8. `RUNBOOK.md` gets a short "Production" section pointing to `playbook/go-live.md` and stating the `--env production` rule.

## Checks

- `cd app && npm run ci`
- `cd app && npm run test -- app/api` (the new tests pass)
- `cd app/api && npm run predeploy:check` is expected to FAIL today on the placeholder id; paste the output in the final message.

## Out of scope

- Static assets, headers, retention, observability.
- Any wrangler login, deploy, secret or D1 command.
- Choosing the Groq model (owner decision); keep it one line to change.
