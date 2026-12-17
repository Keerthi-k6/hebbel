---
id: P2-53
title: The usage tracker meters a requests-per-day limit in requests, not tokens
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-46]
turn_budget: 40
---

From the queue session (2026-12-17), a tooling bug in the P2-46 usage estimate. The provider's daily 429 on `qwen/qwen3.8-27b` is a requests-per-day limit (RPD, "Limit 100, Used 100"), not a tokens-per-day limit. `provider.ts` reads any "per day" 429 as tokens and writes the number into `usage.limits` as `limitTokens`, so `usage.json` now holds `"qwen/qwen3.8-27b": 100`. The 90% early stop then treats every call over 100 tokens as over budget. After the provider's real reset, `content:run` still said "about 0 of 100 tokens today" and slept until the next UTC midnight, a full day for nothing. Only a hand edit of `content/staging/usage.json` clears it, and an RPD reply writes it back.

## Goal

A 429 that names requests per day is metered in requests. The learned request limit and the used count live beside, not inside, the token limit. The early stop, the status line and the resume estimate all use the right unit, and a stored implausible token limit never blocks a run.

## Read first

- `app/tools/content/src/provider.ts` (the 429 body parse near `limitTokens`, `ProviderRateLimit`, the "per day" test)
- `app/tools/content/src/usage.ts` (`loadUsage`, `recordProviderRate`, the `limits` override, the 90 percent early stop, the status line)
- `app/tools/content/src/usage.test.ts`, `provider.test.ts` (the fake-provider 429 pattern from P2-46)
- `tasks/done/P2-46-*.md` (the origin)
- `content/staging/run-summary.md` pattern only; never read `usage.json` values into logs beyond counts

## Allowed files

- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts`
- `app/tools/content/src/usage.ts`, `app/tools/content/src/usage.test.ts`
- `app/tools/content/src/run.ts`, `app/tools/content/src/run.test.ts` (only if the status line or the wait message needs the unit)

## Acceptance criteria

- The 429 parse tells the unit apart: "tokens per day (TPD)" stays tokens exactly as today; "requests per day (RPD)" is a request limit. Per-minute replies (TPM, RPM) keep today's handling. The unit is read from the reply text, not guessed from the number.
- An RPD reply writes `requestLimits[model]` and the day's `requests` count (calls made, with the provider's used count winning, like P2-46's token reconciliation). It never writes `usage.limits`.
- The 90 percent early stop for a model with a request limit compares calls made today with that limit, and the status line reads "about N of M requests today (estimate)". The token model's line is unchanged. Models with both limits stop on whichever passes 90 percent first and the message names the unit.
- The resume estimate for an RPD stop is the next UTC midnight, or the provider's retry-after when it gives one, whichever is later than now. A run never waits for a time that has already passed, and never waits past one UTC day for a reset that already happened.
- Self-heal: a stored `limits` entry below a sane floor (1000 tokens, an estimate recorded in one constant with a comment) is ignored on load, so the existing `qwen/qwen3.8-27b: 100` entry stops blocking without a hand edit. Use the file's data as given and never rewrite it just to drop the entry unless the next write does so naturally.
- Old `usage.json` files (no `requestLimits`, no `requests`) load unchanged.
- No change to the table limits (`DAILY_TOKEN_LIMITS`), the per-minute pacing, the redraft cap or the report formats.
- Tests, fake provider only, no key and no network: an RPD 429 body (the real shape: `Rate limit reached for model ... on requests per day (RPD): Limit 100, Used 100, Requested 1`) records requests and leaves `limits` alone; a TPD 429 still records tokens; the early stop at 90 of 100 requests and not before; the status line unit; the stale `{"qwen/qwen3.8-27b": 100}` entry is ignored; the resume time is in the future and within one UTC day; an old file loads. Include a failure path: a malformed reply body keeps today's behaviour.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Choosing or changing the second-model provider or model, the token table values, and any live run (the owner's keyed run, later).
- Reading or editing `content/staging/usage.json` by hand as part of the task.
