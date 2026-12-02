---
id: P2-25
title: Fill re-verifies after redraft and continues past failures; weak top-up rounds trigger a redraft; subjects must support 20+ citable answers
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-24]
turn_budget: 70
---

From decision D-114, top priority, right after P2-24's first real run. The owner's `content:fill --from 2026-12-02 --days 3` stopped after the first prompt redraft with "verify report is stale, run verify" and exit 1 — days 12-03 and 12-04 were never reached, and the summary was written before the final verify. Also, top-up rounds on exhausted topics were wasted: prompt 1 merged 1 and 2 new answers; prompt 5 merged 24 with 1 valid.

## Goal

Fill runs the whole range without stopping on its own bookkeeping, spends no top-up rounds on exhausted subjects, and only drafts prompts whose subject can actually carry 20+ answers.

## Read first

- `ops/decisions.md` (D-114 — the six-part fix; D-112 for the fill contract; D-111 for the top-up/redraft machinery)
- `app/tools/content/src/fill.ts`, `fill.test.ts` (the chain, the stop rules, the summary)
- `app/tools/content/src/generate.ts` (topUp, redraftPrompt, the repair loops, PROMPTS_SYSTEM, the topic draw)
- `app/tools/content/src/topics.ts` (the pool, usedTopics, drawTopics)
- `app/tools/content/src/verify.ts` (currentReport, the seal, promptActions)
- `app/tools/content/src/generate.test.ts`, `verify.test.ts`, `fill.test.ts` (the fake-provider patterns)

## Allowed files

- `app/tools/content/src/fill.ts`, `app/tools/content/src/fill.test.ts`
- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts`
- `app/tools/content/src/topics.ts`, `app/tools/content/src/topics.test.ts`
- `app/tools/content/src/verify.ts`, `app/tools/content/src/verify.test.ts` (only if the stale-report handling needs it)

## Acceptance criteria

- Re-verify after redraft: a redraft changes the day, so fill re-verifies automatically before the next step and never surfaces "verify report is stale" as a stop; the stale-report condition cannot end the run.
- Continue past failed days: a day that fails after its full budget is recorded as failed and the next day runs; the run still stops only for the D-112 stop rules (3 consecutive failed days, a permanent provider stop).
- Weak top-up rounds trigger a redraft: if a top-up round gains fewer than 3 valid answers or fewer than 3 new distinct answers for a prompt, that prompt is redrafted with a new subject at once (within the existing per-prompt redraft cap), instead of burning the second top-up round on an exhausted subject.
- Summary from the final state: the summary table and content/staging/fill-summary.md are written after the last step of the last day, reflecting the final verified state of every day the run touched.
- Subject quality: the prompt-stage instruction requires subjects with 20 or more well-known citable answers, and the topic pool is pruned to topics that can carry that (narrow or obscure pool entries are removed; the pool-size test for 14 days still passes after the prune).
- Fake-provider tests: the redraft-then-reverify-then-continue chain; a failed day followed by the next day running; the weak-round redraft trigger (both the under-3-valid and the under-3-new-distinct cases); the summary reflecting the final state; the pruned pool still supporting 14 days.
- The minimum of 12 valid answers per prompt is not lowered.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing either model or the caps, lowering the 12 minimum, publishing any day, the P2-18/P2-19 ids, any key handling, the API Worker.
