---
id: P2-16
title: content:verify paced, resumable and honest about 429s; the generator avoids repeated prompts
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-15]
turn_budget: 60
---

From decision D-103, before the rest of the P2 chain. The owner ran content:verify on the 14 staged days and every day failed. Two causes: (1) the recheck calls are unpaced (98 calls, one per prompt) and every error including HTTP 429 is reported as recheck_unparsable — most are the free-tier rate limit, not bad replies; (2) the same prompt text repeats across days because each day was drafted without seeing the others. Also one injection_suspected on the InternLM GitHub README (likely a false positive — check it, do not skip it).

## Goal

verify survives the rate limits with honest failure kinds and resumes; the generator never stages a prompt that repeats an earlier day's; the owner can redraft the named duplicate days.

## Read first

- `ops/decisions.md` (D-103 — the three-part fix; D-102 for the P2-15 budget to reuse)
- `app/tools/content/src/verify.ts` (the recheck loop, the withBackoff, the catch that turns every error into "no usable verdict", the report write)
- `app/tools/content/src/provider.ts` (the P2-15 budget: paceGenerate, the Retry-After parsing, DailyLimitError; the recheck task's call path)
- `app/tools/content/src/generate.ts` (the draft request, the staging write, the resume skip)
- `app/tools/content/src/cli.ts` (the verify and generate entries, the --force flag)
- `app/tools/content/src/pipeline.test.ts`, `verify.test.ts` (the fake-provider patterns)

## Allowed files

- `app/tools/content/src/verify.ts`, `app/tools/content/src/verify.test.ts`
- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts`
- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts`
- `app/tools/content/src/cli.ts`
- `app/tools/content/src/pipeline.test.ts`

## Acceptance criteria

Part 1 — verify paced, honest, resumable:
- The recheck model reuses the P2-15 token budget and the Retry-After handling (the budget keyed per role or shared — name the choice); the waits print in seconds, no secrets.
- The failure kinds separate: a 429 or a network error retries (the budget and the Retry-After first) and then stops the run with a message and the resume time — it is NEVER reported as recheck_unparsable; only a reply that arrived and cannot be parsed counts as unparsable, with one retry.
- verify is resumable: each day's report is written as the day finishes, and a day whose report is current is skipped unless --force.
- Tests: a 429 on the recheck that retries and succeeds; a 429 that stops the run and is not reported as unparsable (the failure path); a resumable verify (a rerun skips the finished days).

Part 2 — the generator avoids repeats:
- Each draft request carries the prompt texts already staged (and the published bank) as a list to avoid; the near-duplicate score is checked before staging, so a draft that repeats an earlier prompt is redrafted instead of staged.
- A command or flag redrafts named days (--force with --from and --days covers it, or a named-days form — name the choice), and the run output names the days to redraft.
- Tests: a duplicate prompt that triggers a redraft; the avoid-list reaching the request (asserted in the fake provider).

Part 3 — the InternLM flag:
- Check the injection_suspected on https://github.com/InternLM/InternLM by reading the source page: if it is the README text tripping the detector, record the finding in the final message (the owner checks it by hand in the spot check); do not weaken the detector.

Both: `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Publishing any day (the owner's call after the re-verify), the P2 chain, any key handling, weakening the injection detector.
