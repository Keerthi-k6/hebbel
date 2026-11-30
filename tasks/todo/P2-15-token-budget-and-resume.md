---
id: P2-15
title: content:generate paces by tokens, honours Retry-After, and resumes over staged days
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-14]
turn_budget: 50
---

From decision D-102, right after P2-14, before the P2 chain. The owner's run after P2-14 works (days 12-02 and 12-03 first attempt, 12-04 repaired on attempt 2) but then HTTP 429 stopped it with three days staged. Each call uses about 4000 completion tokens; the free tier allows about 8000 tokens per minute.

## Goal

The generator survives the free-tier limits: a rolling token budget, the Retry-After headers honoured, and a resumable run that never re-burns tokens on staged days.

## Read first

- `ops/decisions.md` (D-102 — the five-part fix; D-098/D-101 for the constants and the repair loop already in place)
- `app/tools/content/src/provider.ts` (the 429 backoff from P2-00, the usage numbers from P2-14's AttemptInfo, GENERATE_PACE_MS)
- `app/tools/content/src/generate.ts` (the day loop, the staging write, the repair loop)
- `app/tools/content/src/cli.ts` (the --from/--days/--number flags, where --force slots in)
- `app/tools/content/src/provider.test.ts`, `generate.test.ts` (the fake-provider patterns, the fake clock)

## Allowed files

- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts`
- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts`
- `app/tools/content/src/cli.ts`
- `app/tools/content/src/pipeline.test.ts`

## Acceptance criteria

- The rolling token budget: keep a one-minute rolling budget from the usage numbers the API returns (the completion tokens per call) and wait until the next call fits; a floor of about 30 seconds between calls on this model (a named constant, an estimate). The fixed GENERATE_PACE_MS gap is replaced or subsumed.
- The 429 handling: on a 429 read the Retry-After header (and the x-ratelimit reset headers) and wait that long plus a second, then retry, before the exponential backoff; the wait prints in seconds (no secrets).
- The resumable run: a day whose staged file already exists and passes the schema is skipped (a --force flag redrafts it); a rerun with the same arguments continues where it stopped and never burns tokens on staged days.
- The daily limit: a 429 whose headers or message say the limit is per day stops the run with a clear message naming when to resume.
- Tests with the fake provider: a 429 with Retry-After then success; a rolling budget that spaces calls; a rerun that skips staged days (and --force redrafting); the daily-limit message. At least one failure path per area.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- The live run itself (the owner continues by hand until this merges, then re-runs), the fixture refresh (P1-119), the P2 chain, any key handling.
