---
id: P2-46
title: The usage estimate reads the provider's truth: correct limits, full token counting, and a 90% early stop
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-45]
turn_budget: 50
---

From the corp session (2026-12-04), a tooling bug in the usage estimate. The owner's last fill printed "openai/gpt-oss-120b: about 104774 of 1000000 tokens today (estimate)" and moments later the provider returned 429 on tokens per day: "Limit 200000, Used 199118" for the same model.

## Goal

The estimate never lies: the limits table is right, every call's tokens are counted, the provider's own rate-limit numbers are the source of truth where available, and the runs stop early with the resume time before a surprise 429 can kill a day mid-flight.

## Read first

- `app/tools/content/src/usage.ts` (the tracker: DAILY_TOKEN_LIMITS — the gpt-oss entry says 1,000,000, the org's real TPD is 200,000; the per-call recording; checkDailyLimit; usageLine)
- `app/tools/content/src/provider.ts` (callOnce: what the response headers and body carry — x-ratelimit-remaining-tokens or the limit/remaining values in the 429 body; what the tracking wrapper records — prompt plus completion, or completion only; which calls reach the wrapper: recheck/verify batches, retries, failed schema calls)
- `app/tools/content/src/run.ts` (the run loop's limit handling)
- `app/tools/content/src/fill.ts` (the fill's limit handling)
- `app/tools/content/src/usage.test.ts`, `provider.test.ts` (the existing patterns)

## Allowed files

- `app/tools/content/src/usage.ts`, `usage.test.ts`
- `app/tools/content/src/provider.ts`, `provider.test.ts`
- `app/tools/content/src/run.ts`, `run.test.ts` (the early stop)
- `app/tools/content/src/fill.ts`, `fill.test.ts` (the early stop, only what the stop needs)

## Acceptance criteria

- The limits table corrected: the gpt-oss-120b daily limit is 200,000 (the org's real TPD), and every other entry gets a comment naming its source; the constants stay named estimates the owner can tune.
- Full counting: every model call records prompt plus completion tokens — including recheck/verify batches, retries within a call, and calls that fail schema validation or parsing (the tokens were spent). The recording path is audited so no call class is missed; a test proves a failed-parse call and a retried call both count.
- The provider's truth where available: when a response carries rate-limit numbers (the x-ratelimit-* headers, or the limit/used values in a 429 body), the tracker reconciles with them — the provider's numbers win (update the running count to the provider's used value, and the limit if it differs from the table). A test with a fake provider returning the real 429 body shape ("Limit 200000, Used 199118") proves the reconciliation.
- The 90% early stop: content:run and content:fill check the estimate before each day (and the run before each wait-retry cycle); when the estimate crosses about 90% of the real limit (a named constant, an estimate), they stop cleanly with the resume time — the same honest-stop shape as the existing limit stops — instead of failing mid-day on a surprise 429. Tests cover the early stop on both commands.
- No model calls anywhere in this task.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Publishing or drafting any day, app/web, the P2-18 id, any model calls, any deploy.
