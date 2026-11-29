---
id: P1-43
title: API client, session id and dev proxy
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-08, P1-21, P1-23, P1-37]
turn_budget: 60
---

Agent: `builder-ui`. From D-029 (a dev proxy, so no CORS headers) and D-039 (a phone must be able to play). Lockfile order: this task adds two workspace links to `app/web/package.json`, so run it when no other lockfile task is in progress.

## Goal

A typed browser client for the API in `app/web/src/game/api/`, a session id that works on a phone over plain `http://`, and a proxy in the Astro dev server so the browser only ever talks to its own origin.

## Read first

- `ops/decisions.md` (D-011, D-029)
- `docs/architecture/contracts/api.ts`, `app/packages/contracts/src/api.ts` (schemas, `API_BASE_PATH`, `SESSION_HEADER`)
- `app/packages/game-core/src/state/store.ts` (the `makeSessionId` option)
- `app/api/src/app.ts` (the routes and status codes the client must handle)
- `app/web/astro.config.mjs`

## Allowed files

- `app/web/src/game/api/**` (new)
- `app/web/astro.config.mjs` (add the proxy; keep `devServerFsDeny` as it is)
- `app/web/src/dev-server-config.test.ts`
- `app/web/package.json` (add `@hebbel/contracts` and `@hebbel/game-core` as workspace dependencies, `"*"`, and nothing else)
- `app/package-lock.json` (the two workspace links only)

## Acceptance criteria

- A client with one function per endpoint: today's day, a day by id, answer, timeout, report and health. Every request body is checked with the contract request schema before it is sent, and every response is parsed with the contract response schema. A response that fails parsing is an `ApiError` of kind `bad_response`, never a partly trusted object.
- Requests use the relative path from `API_BASE_PATH` (same origin) and send the session header. No absolute URL and no origin is hard-coded.
- Typed errors: `rate_limited` (with `retryAfterSec`), `network` (offline or the server is down), `bad_request`, `not_found`, `day_not_open`, `internal` and `bad_response`. Each has a short, friendly, sentence-case message for the UI. No error carries the player's answer text, and nothing logs it.
- A 10 second timeout on every call. `answer` is never retried automatically (the server allows one scored attempt per prompt). The idempotent reads may retry once.
- `makeSessionId()` returns a version 4 UUID built with `crypto.getRandomValues`, not `crypto.randomUUID`, because a phone on `http://<lan address>` is not a secure context and `randomUUID` is missing there. The result passes `z.uuid()` (the player-state schema), checked by a test with a stubbed crypto that has no `randomUUID` and no `subtle`. A test also shows two calls differ.
- The Astro dev server proxies `/api/v1` (only that prefix) to `http://127.0.0.1:8787`. The proxy is dev only. A config test shows the prefix, the target and that no other path is proxied.
- No CORS header is added anywhere. The Worker is not edited.
- Failure paths tested: `rate_limited` with and without `Retry-After`, a network failure, a 500, a malformed JSON body and a schema mismatch.

## Checks

- `cd app && npm run ci`

## Out of scope

- The Worker, the contracts, state and scoring.
- The LAN host binding and the filesystem allow list for the dev server (P1-49).
- Any UI.
