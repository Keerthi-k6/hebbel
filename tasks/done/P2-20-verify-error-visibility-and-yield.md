---
id: P2-20
title: Verify prints sanitised provider errors (400 permanent), drafts 18-20 answers per prompt, rechecks against the prompt, drop counts and --only
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-17]
turn_budget: 60
---

From decision D-107, after the D-105 batch review. The owner's `content:verify --force` run now paces fine (P2-15/P2-16/P2-17 hold), but two problems remain: (1) the run stopped with HTTP 400 on the second-model call and the message hides the provider error (it is not a rate limit), and (2) the yield is low — day 2026-12-02 dropped 46 answers (12 source_missing_answer, 10 source_failed, 24 recheck_failed, including obvious ones like Python), leaving 4 to 6 valid answers per prompt where 12 are needed. The report is `content/staging/reports/2026-12-02.json` (private staging data; read it for the diagnosis, never publish it).

## Goal

The verify run is debuggable and the yield is high: provider errors are visible (with 400 permanent), the generator drafts enough answers per prompt with real sources, the recheck judges against the prompt, and one day can be tried first.

## Read first

- `ops/decisions.md` (D-107 — the six-part fix; D-098/D-101/D-102/D-103/D-104 for the constants and machinery already in place)
- `content/staging/reports/2026-12-02.json` (the failing run's report — the drop reasons per prompt, and any error text it captured)
- `app/tools/content/src/provider.ts` (errorFrom, the 429 classification, RequestTooLargeError, the per-role pacing)
- `app/tools/content/src/verify.ts` (the recheck request building, the drop accounting, reportIsCurrent)
- `app/tools/content/src/generate.ts` (the draft loop, the repair loop, the source fetching and source_missing_answer/source_failed paths)
- `app/tools/content/src/cli.ts` (the command flags)
- `app/tools/content/src/provider.test.ts`, `verify.test.ts`, `generate.test.ts` (the fake-provider patterns)

## Allowed files

- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts`
- `app/tools/content/src/verify.ts`, `app/tools/content/src/verify.test.ts`
- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts`
- `app/tools/content/src/cli.ts`
- `app/tools/content/src/source.test.ts` (only if the source-fetch failure paths need test markers)

## Acceptance criteria

- Error visibility: for a non-429 provider error the run prints a sanitised provider error text (status, the provider's message, the model, the day and prompt id; never the request body, never the key, never player or answer text beyond the prompt id). A 400 is permanent — no retries — and the stop message names it as a provider rejection, distinct from the rate-limit and too-large stops. The sanitising helper is tested (a fake provider error carrying canary text shows the canary is not echoed raw; the status and message are).
- The 400's cause: diagnose from the report and the code why the second-model call returned 400 (for example a request field the model rejects, a malformed message, an unsupported parameter for qwen/qwen3.8-27b) and fix the request so the call succeeds with the fake provider asserting the fixed shape. Record the cause in the final message and as a comment at the fix.
- Draft volume: the generator drafts 18 to 20 answers per prompt (a named constant, an estimate the owner can tune), each with a canonical-page source (the source fetch and its source_missing_answer/source_failed paths unchanged in shape, but the higher volume must not trip the near-duplicate rejection for genuinely distinct answers).
- Recheck against the prompt: the recheck request includes the prompt text and asks the model to judge "is this a valid answer to this prompt" (ids-only replies and the batching from P2-17 unchanged); the fake-provider tests assert the prompt is present in the request and the judge wording matches.
- Drop counts per prompt: the verify summary prints, per prompt, how many answers were drafted and how many dropped, with the drop reasons counted (source_missing_answer, source_failed, recheck_failed, duplicate and any other), so the owner can see the yield per prompt at a glance.
- `--only` flag: `content:verify --only 2026-12-02` (and the same flag on generate if the task's flow needs it) restricts the run to the named day; without the flag the behaviour is unchanged. A test covers the flag parsing and the single-day run.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing either model (a swap is a one-line constant and a new decision), publishing any day, the P2-18/P2-19 ids or the parked tasks, any key handling, the API Worker.
