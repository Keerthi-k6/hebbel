---
id: P2-61
title: Community stats endpoint: players today, score distribution, percentile, and the most common answers only once the day is closed
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-54, P2-56]
turn_budget: 40
---

From `ops/phase-4-plan.md`, item 4. ADR-013 describes a stats panel after each round: how many played, the score distribution, the player's percentile and the most common answers. ADR-012 says answers stay hidden until the day is over. P2-54 freezes the response schema (a union on `dayClosed`, `mostCommon` only on the closed arm) and the route path. The endpoint works with no account: it reads the anonymous `locks` and `answer_counts` data the game already writes. The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

On the route: the P2-54 contract names `API_BASE_PATH + "/stats/:dayId"`. Use exactly the path constant and schema it exports. If that differs from any other spelling in the plan, the contract wins.

## Goal

`GET /api/v1/stats/:dayId` returns the validated stats payload for an open or closed day, with `mostCommon` present only when the day is closed, built from existing data, rate limited, logged without answer text, and working with no account.

## Read first

- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (answers hidden until the day is over, hashed session ids, no stored IPs, the 2 KB limit applies to request bodies and this is a GET)
- `docs/architecture/adr/013-accounts-friends-community.md` (the community layer)
- `ops/phase-4-plan.md` (item 4)
- The stats schema and path constant P2-54 adds to the contracts package under `app/packages/contracts/src/` (`StatsResponseSchema`, the route path, `AccountErrorCodeSchema` is not needed here: use the existing error codes)
- `app/api/src/app.ts` (how routes are mounted, the shared `gate` helper, `runtimeFor`, `clockOf`, the request log, `fail`), `app/api/src/ratelimit.ts` (`FixedWindowLimiter`, per-isolate, in memory), `app/api/src/session.ts` (`hashSession`: the per-day salted hash, the raw id is never stored), `app/api/src/http.ts` (`fail`)
- `app/api/src/rarity.ts` (`buildRarity`: the estimated-below-`RARITY_MIN_SAMPLES` rule and the top-answers rule to reuse, not copy) and `app/api/src/storage/sessions.ts` (`getCounts`, the `locks` row and its stored result)
- `app/api/src/content/days.ts` (`findDay`, `openDays`: how open, closed and unknown days are told apart, and the grace window)
- `app/api/src/obs.ts` and `app/api/src/obs.test.ts` (the closed event set, the field allowlist, `routePattern`)
- `app/api/src/og/handler.ts` (a route module mounted by `createApp`, for the naming and wiring pattern)
- `app/api/src/storage/results.ts` from P2-56, if its daily-results read fits; the stats here come from `locks`, so it is optional

## Allowed files

- `app/api/src/stats/handler.ts`, `app/api/src/stats/handler.test.ts` (the route module and its tests)
- `app/api/src/storage/stats.ts`, `app/api/src/storage/stats.test.ts` (read functions over `locks` and `answer_counts`)
- `app/api/src/app.ts` (the mount line and the limiter wiring only), `app/api/src/app.test.ts` (additions only)
- `app/api/src/obs.ts`, `app/api/src/obs.test.ts` (the stats event and the route pattern)

If the contract path or schema is missing or does not fit what the data can give, stop and say so. Do not edit the contracts package, `app/api/src/env.ts` or `app/api/wrangler.toml`: no new var is needed. Reuse `RATE_LIMIT_IP_PER_MIN` and `RARITY_MIN_SAMPLES`.

## Acceptance criteria

- **The route** is mounted under `API_BASE_PATH` using the path constant from the contract. The day id is parsed with `DayIdSchema`: a bad id is 400 `bad_request`, an unknown day is 404 `not_found`, a day not yet open is 404 `day_not_open`.
- **Open day.** The payload parses as the open arm of `StatsResponseSchema` and carries no `mostCommon`, not even an empty list. **Closed day.** It parses as the closed arm and carries `mostCommon` per prompt id, at most 3 entries of `display` and `pct`, built through the existing rarity rules (estimated shares below `RARITY_MIN_SAMPLES`, unlisted answers only above the existing minimum, `shown = 1` only). Both arms are produced by parsing through the schema before sending, so a leak fails loudly.
- **Closed means closed.** The day is closed only when the content rules and the grace window say so (the same clock as `/answer`), never by a client parameter. A test sits on the boundary: one minute before the grace window ends the day is open and has no `mostCommon`, one minute after it has.
- **No answer text beyond that list.** The open arm contains numbers and ids only. No normalised answer, display string, tier name per answer or prompt text appears anywhere else in either arm. A test serialises an open-day response and asserts none of the seeded answer strings occur in it.
- **The numbers.** `players` is the count of distinct session hashes with a scored or timed-out result for the day's prompts (`locks`), excluding results flagged as dev-stub scored. `distribution` is bucketed totals of points per session, built with a SQL `GROUP BY` and not by loading rows into the Worker. `estimated` is true below `RARITY_MIN_SAMPLES` players, matching the contract. The percentile is the share of players the caller scored above or equal to, as the contract defines it; it is null when no session header is given, when the session has not finished the day, or when the session has no rows. The caller's hash is computed with `hashSession` from the day's id and the session header, never stored or logged.
- **Works with no account and no session header.** Without the header the response is still 200 with `percentile: null`. With an invalid header it is 400 `bad_request`.
- **Rate limits** follow `ratelimit.ts`: a per-IP `FixedWindowLimiter` (and per session when a header is present) on this route, in memory, no stored IPs, `429 rate_limited` with `Retry-After` through `fail`. The stats limiter is separate from the answer limiter, so reading stats never uses up a player's answer calls.
- **Caching.** The response stays `no-store`, because the percentile is per caller. No `cache-control` header opens a public cache on a payload that can carry a caller field.
- **Observability** follows `obs.ts`: one closed event name for stats (for example `stats`) with `route`, `status`, `ms` and `dayId` only, added to the closed set and the field allowlist test, and `routePattern` maps the path to the pattern, never the raw URL. The line carries no answer, session id, hash or IP. The obs tests prove an extra field is dropped.
- **Failure paths**, each with a test: a bad day id, an unknown day, a future day, a bad session header, a rate-limited call, an empty day (zero players, no divide by zero, `estimated` true, percentile null), corrupt stored result JSON in a `locks` row (skipped, never a 500), and a schema parse failure (the route returns 500 `internal`, not the unparsed object).
- Existing routes, tests and the request log behave as before. No new dependencies.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- Any UI, the stats panel, and the recap.
- Accounts, sign-in, leagues, standings and the `daily_results` tables (this reads the anonymous `locks` and `answer_counts` only).
- Excluding sessions that answered every prompt in under a second (ADR-012): `locks` holds no per-answer timing, so that filter needs a decision. Say so in the final message rather than guessing.
- Changing the contracts, `app/api/src/env.ts`, `app/api/wrangler.toml` or the retention job. Stats for days older than `SUBMISSION_RETENTION_DAYS` come back empty because `locks` are deleted at 30 days (an owner decision on keeping aggregates is open; note it, do not solve it).
