---
id: P2-02
title: Static assets on the Worker and the live web build
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-01]
turn_budget: 50
---

## Goal

One origin: the production Worker serves `/api/v1/*` from code and everything else from the built site as static assets. Add a live web build that checks its own output for leaks, and a one-command deploy script that cannot skip the checks. The browser client already calls the relative path `/api/v1`, so it needs no base URL and no proxy in production. No agent deploys. Builder: the ui builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 1 and 5)
- `app/api/wrangler.toml` (the `[env.production]` block from P2-01), `app/api/package.json`
- `app/web/package.json`, `app/web/astro.config.mjs` (the proxy is dev only), `app/web/src/game/api/index.ts` and `client.ts` (relative `API_BASE_PATH`)
- `app/web/src/layouts/demo-build.test.ts` and `seo-build.test.ts` (existing leak checks and the Pinecone and Qdrant allowlist), `app/api/scripts/build-content.mjs`
- `docs/architecture/adr/004-api-and-hosting.md`, `tasks/todo/P1-18-phase-1-exit.md` (D-029 leak check, D-017 lab route)

## Allowed files

- `app/api/wrangler.toml`
- `app/api/package.json`
- `app/web/package.json`
- `app/web/src/build/check-live-dist.ts` (new), `app/web/src/build/check-live-dist.test.ts` (new)
- `app/api/src/config.test.ts` (one planted string only, granted by the queue session under the D-063/D-066 standing permission: the P2-01 failure-path test plants a verbatim copy of the old assets block, which this task's criterion-1 change made stale, so the plant had silently become a no-op and CI failed; the planted string was synced to the new block with a keep-in-sync comment, test intent unchanged)

If another file is needed, stop and say so.

## Acceptance criteria

1. `[env.production]` gets an `assets` block: `directory = "../web/dist"`, `not_found_handling = "404-page"`, and `run_worker_first = ["/api/*"]` so only API paths reach Worker code. Check the key names against `npx wrangler deploy --help` and the wrangler 4.169 docs. If `run_worker_first` as a list is not supported, stop and report.
2. `app/web/package.json` gains `build:live`: runs `astro build` with no `PUBLIC_STATIC_DEMO`, no `PUBLIC_BASE_PATH`, and the site private by default (`PUBLIC_SITE_INDEXABLE` unset), then runs the dist check from criterion 3. `PUBLIC_SITE_URL` may stay at its placeholder in the private phase.
3. `check-live-dist.ts` (runs under `node --no-warnings --experimental-strip-types`, no new packages) takes a dist folder and fails, naming file and rule but never printing the matched text, when any built file contains: `127.0.0.1`, `localhost`, the static demo stand-in client or its bundled fixture day (find the marker strings in the demo code path), `__hebbelLab`, `JUDGE_MODE`, `dev-stub`, `local-dev-only-seed`, `.dev.vars`, a key-shaped string (`gsk_` followed by 20 or more characters), or any base64 or JSON form of the bundled content. For the last rule it decodes `app/api/src/content/bundled.generated.ts` (every day and fixture) and fails if the dist contains a prompt id, an explanation, a source URL, or any listed answer or alias of 12 or more characters that does not also appear in the allowlisted guide copy. The Pinecone and Qdrant strings in the guide example panel stay on the allowlist already used by the existing leak checks (reuse, do not copy it twice if an export exists). The dev lab page must be only the production stub: fail if `dist/dev/lab/index.html` is larger than 12 KB (estimate of the stub size is about 6 KB) or contains the lab handle.
4. `check-live-dist.test.ts` covers each rule with a passing fixture folder and one failing fixture per rule (written to a temp folder under the repository's `.cache/`), including a content leak that is only present base64-encoded in the fixture.
5. `app/api/package.json` gains `deploy:dry` (`npm run build:live -w @hebbel/web && wrangler deploy --dry-run --env production --outdir .cache/dry`, so the leak check always runs before any upload and a stale demo build in `dist` is never used) and `deploy` (`npm run predeploy:check && npm run build:live -w @hebbel/web && wrangler deploy --env production`). Neither sets `XDG_*`, `WRANGLER_LOG_PATH` or any cache redirect, so wrangler login state stays in the owner's home folder and never in the repository. Add a comment in the pull request text (not in package.json) explaining why.
6. `deploy:dry` exits 0 offline with the live build present, and the printed upload list includes `index.html` and no file from `app/api/src/content/` other than inside the Worker bundle. If `--dry-run` asks for a login, report it and drop the dry-run claim instead of faking it.
7. No change to client code: `grep -rn "workers.dev\|127.0.0.1" app/web/src --include=*.ts --include=*.tsx` shows only tests and the dev proxy constants in `astro.config.mjs`.

## Checks

- `cd app && npm run ci`
- `cd app && npm run build:live -w @hebbel/web` exits 0, and again with a planted `__hebbelLab` string in a built file the check exits non-zero (covered by the test).
- `cd app/api && npm run deploy:dry` exits 0 (or the report in criterion 6).

## Out of scope

- Headers, CSP and robots handling (P2-03).
- Any real deploy, login or cloud call.
- Removing the dev lab route (before public, P1-18).
