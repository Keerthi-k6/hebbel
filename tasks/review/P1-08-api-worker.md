---
id: P1-08
title: API Worker
phase: 1
workstream: api
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-06, P1-24]
turn_budget: 100
---

## Goal

Build the Cloudflare Worker in `app/api/` with every v1 endpoint, running locally with `wrangler dev` and local D1.

## Read first

- `../contracts/api.ts`, `../contracts/config.ts`, `../adr/004-api-and-hosting.md`, `../adr/005-data-and-cache.md`, `../adr/012-privacy-anti-cheat-abuse.md`, `../04-threat-model.md`

## Allowed files

- `app/api/**` (including `wrangler` config, D1 migrations, tests), `app/package.json` (scripts only, and the `overrides` for `undici@7.30.2` and `sharp@0.35.5` only, D-029)
- `app/package-lock.json` (the new `hono`, `wrangler`, `@cloudflare/workers-types` and `miniflare` entries only), exact version pins (ADR-011) (D-024). The security review checks each new package
- `content/fixtures/**` (new): one valid day built from the seven v7 demo prompts, so the API does not wait for P1-09

## Acceptance criteria

- (D-021) A judge `hall` verdict is scored for this request only and is never written to the cache. A test covers it.
- (D-021) A matched bank hit is served at the lower of its stored bank tier and the current curated tier. A test covers a stale bank entry that is higher than the curated list.
- (D-021) The runbook notes for the weekly review say that when the unlisted cap changes, the judge-written cache entries are flushed first, because the frozen cache entry has no confirmed marker.
- (D-011) When the judge is unavailable or the budget is exhausted, the `no_signal` response says which (`judge_unavailable` or `budget_exhausted`) in a field the client can read. If the frozen API contract has no such field, do not change it: write `ops/reviews/contract-change-<n>.md` for the planner. A test covers both reasons.
- Hono app with `GET /api/v1/day/today`, `GET /api/v1/day/:dayId`, `POST /api/v1/answer`, `POST /api/v1/timeout`, `POST /api/v1/report`, `GET /api/v1/health`. Every body validated with the contract schemas; unknown fields rejected; bodies over 2 KB rejected.
- Content loaded from bundled day files in `content/days/`, falling back to `content/fixtures/` when no published day exists (build step validates them). `GET day` returns the public view only, asserted by a test that no answer, alias or tier leaves the Worker before scoring.
- D1 migrations for the tables in ADR-005. Score cache, bank and count implementations for the scoring package.
- One scored attempt per prompt per session (locks), `no_signal` retry counting, grace window, distinct-session counts, rarity with `RARITY_MIN_SAMPLES`.
- Session id from the `x-hebbel-session` header, stored only as a hash with a daily rotating salt. IPs used only in memory for rate limits.
- Rate limits per session and IP (working values from `config.ts`), daily judge budget.
- Config parsed and validated at start-up; secrets from `.dev.vars` locally (gitignored).
- Integration tests on the local Worker runtime for every endpoint and error code.
- Wrangler state and logs stay inside `app/`; anything that still writes outside the repository is listed in the audit entry.

- The server marks a `no_signal` caused by `judge_unavailable` or `budget_exhausted` so the client can tell it apart from an unrecognised answer (D-011). If the frozen API contract has no field for the reason, do not change it: write `ops/reviews/contract-change-<n>.md`.

## Checks

- `cd app && npm run ci`
- Manual: `npm run dev` starts the API locally (checked by the builder on port 8787) (D-029).

## Out of scope

- Deploying (Phase 2), Workers AI binding in production.
