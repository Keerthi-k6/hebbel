---
id: P2-21
title: Generate drafts in smaller calls: prompts first, then answers per prompt, with truncation handled and per-prompt repair
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-20]
turn_budget: 60
---

From decision D-109, right after P2-20. The owner ran `content:generate --only 2026-12-02 --force`: the single-day call (7 prompts x 20 answers with sources) hit the 8000 completion cap (`finish_reason: length`), then the provider returned HTTP 400 "Failed to generate JSON" on the cut-off reply. One call for the whole day is too big now that P2-20 raised the draft volume.

## Goal

The generator drafts a day through smaller calls that fit the completion cap: the prompt texts in one call, then the answers for each prompt in one call per prompt, with truncated replies handled and never parsed, and the P2-15 token budget pacing every call.

## Read first

- `ops/decisions.md` (D-109 — the fix; D-107 for the P2-20 shape it builds on; D-102 for the token budget)
- `app/tools/content/src/generate.ts` (the current single-call draft flow, the repair loop, the avoid-list, the near-duplicate gate, rangeFor from P2-20)
- `app/tools/content/src/provider.ts` (MAX_COMPLETION_TOKENS, the per-role pacing, finish_reason if the provider surfaces it, errorFrom, ProviderRejectedError from P2-20)
- `app/tools/content/src/generate.test.ts` (the fake-provider patterns, the captured-request assertions)
- `app/tools/content/src/cli.ts` (--only and --force)

## Allowed files

- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts`
- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts` (only if finish_reason or the truncation signal needs provider-level handling; extended by the queue session under the D-063/D-066 standing permission to cover the test fixture `fixtureProvider` — 22 lines, test-only: pipeline.test.ts, which is outside this task's files, runs generate end to end against the fixture and the old fixture only spoke the single-call day shape, so it would have failed; no protocol behaviour changed)
- `app/tools/content/src/cli.ts` (only if the flags need adjusting to the new flow)

## Acceptance criteria

- Two-stage drafting: one call drafts the 7 prompt texts for the day (with the avoid-list and the near-duplicate check applied as today); then one call per prompt drafts 18 to 20 answers with canonical-page sources (the P2-20 source rules unchanged). No call asks for more than one prompt's answers.
- Truncation handled: a reply whose finish_reason is length (or whose text fails to parse because it was cut off) is never sent to the JSON parser as-is — the run treats it as a failed attempt for that prompt, retries with the same repair machinery, and if the cap is still hit, stops that prompt with a clear message naming the cap and the prompt id, never a raw provider 400 on a cut-off reply.
- Per-prompt repair: the existing repair loop (named feedback, retries) applies per prompt, so one bad prompt does not redraft the whole day.
- Pacing: every call (the prompt-text call and each answer call) goes through the P2-15 rolling token budget with the generate role's limits.
- `--only` and `--force` keep working exactly as after P2-20; a test covers the single-day flow end to end with the fake provider.
- Fake-provider tests: the two-stage call sequence (one prompts call, then N answer calls with one prompt each); a truncated reply (finish_reason length) retried and then stopped cleanly; the repair feedback per prompt; the pacing across all calls; the avoid-list and duplicate gate still applied.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing either model or the caps (a cap change is a one-line constant and a new decision), publishing any day, the P2-18/P2-19 ids, any key handling, the verify side beyond what the flow needs.
