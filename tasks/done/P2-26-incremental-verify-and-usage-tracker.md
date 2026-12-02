---
id: P2-26
title: Incremental verify with cached verdicts, a cheaper recheck, a usage tracker with a daily-limit stop, and failed-subject memory
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-25]
turn_budget: 80
---

From decision D-116, top priority. The owner's content:fill on day 12-03 burned qwen3.8-27b's daily limit (TPD 200000, used 199552) because fill re-verifies the whole day after every step — about 15 full verifies on one day. Day 12-03 ended 12, 12, 0, 12, 1, 4, 11 valid.

## Goal

A fill day costs a fraction of today's tokens: verify only what changed, recheck only what needs judging, stop before the provider's daily limit, and never re-offer a subject that already failed.

## Read first

- `ops/decisions.md` (D-116 — the six-part fix; D-112/D-114 for the fill chain; D-104 for the recheck caps and batching)
- `content/staging/reports/` (the sealed report shape — the cache lives there; private, never published)
- `app/tools/content/src/fill.ts` (the step loop that re-verifies after every step)
- `app/tools/content/src/verify.ts` (verifyDay, the recheck calls, the excerpt building, the report seal)
- `app/tools/content/src/provider.ts` (RECHECK_MODEL, the per-role pacing, the budget stops, errorFrom)
- `app/tools/content/src/topics.ts` (the pool, drawTopics, usedTopics)
- `app/tools/content/src/generate.ts` (topUp, redraftPrompt)
- `app/tools/content/src/report.ts` (the sealed report format — the cache fields go here)
- the test files for all of the above (the fake-provider patterns)

## Allowed files

- `app/tools/content/src/fill.ts`, `fill.test.ts`
- `app/tools/content/src/verify.ts`, `verify.test.ts`
- `app/tools/content/src/provider.ts`, `provider.test.ts`
- `app/tools/content/src/report.ts`, `report.test.ts` (the cache fields' parse and seal)
- `app/tools/content/src/topics.ts`, `topics.test.ts` (the failed-subject list)
- `app/tools/content/src/generate.ts`, `generate.test.ts` (only what the failed-subject check needs)
- `app/tools/content/src/usage.ts` (new — the tracker), `app/tools/content/src/usage.test.ts` (new)
- `app/tools/content/src/cli.ts` (only if the tracker needs a flag or output line; extended by the queue session under the D-063/D-066 standing permission to cover the wiring the acceptance criteria require — the trackingProvider wrap, the recheckProviderWithFallback chain, and the incremental verifyOneDay passing the previous sealed report; no command semantics changed)

## Acceptance criteria

- Incremental verify: fill verifies only the prompts that changed since the last sealed report, and within a prompt only the answers not yet judged. Verdicts are cached in the report, keyed by prompt id, answer id and the excerpt hash (a verdict whose excerpt changed is re-judged; an unchanged answer is never re-sent). The cache is part of the sealed report (hash-covered, stale-report rules unchanged). A test proves a second verify of an unchanged day makes zero provider calls.
- Cheaper recheck: answers that failed their source check are not sent to the recheck model at all (their drop reason is already decided); excerpts sent to the recheck shrink to about 500 characters (a named estimate) centred on the match; the recheck batch size rises to 6 (updating the D-104 constant, a named estimate). The ids-only reply shape and the per-role pacing stay.
- Usage tracker: a local, git-ignored file (under content/staging/ or app/.cache/, never committed) records tokens sent per model per UTC day, updated as calls return. Before a call that would cross the model's daily limit (the limits as named constants, estimates the owner can tune: qwen3.8-27b TPD 200000 and the generator's known limits), the run stops with the provider's resume time (the next UTC midnight) and a clear message — the same honest-stop shape as the P2-15 budget stops, never a mid-call 429. The tracker file is listed in .gitignore if it is not already under an ignored path.
- Failed-subject memory: a subject whose prompt ended a fill run under 6 valid answers goes on a failed-subject list (a local data file under content/staging/, git-ignored or committed per the repo's data conventions — say which in the final message); drawTopics never offers a failed subject again; two failed subjects in the same slot fails the day (the day is recorded failed and the run continues per D-114).
- RECHECK_MODEL as a one-line constant with a fallback list: the constant names the primary; a fallback list (named constants) is tried in order when the primary returns a permanent provider rejection (the P2-20 class) — each fallback preflighted like the primary; the report records which model judged.
- Fake-provider tests: the incremental cache (unchanged day -> zero calls; changed prompt -> only that prompt's unjudged answers; changed excerpt -> re-judged); the failed-source skip; the 500-char excerpt; batches of 6; the tracker counting and the pre-limit stop with the resume time; the failed-subject list blocking a re-offer; the two-failed-subjects rule; the fallback list order and the report's model field.
- Report in the final message: the estimated tokens per day before and after (the arithmetic from the call counts: the old ~15 full verifies vs the new incremental flow, per model).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing the generator model, lowering the 12 minimum, publishing any day, the P2-18 id, any key handling, the API Worker.
