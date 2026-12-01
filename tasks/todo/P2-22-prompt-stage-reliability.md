---
id: P2-22
title: The prompt stage sends allowed categories, feeds validation errors back, and seeds each day from a curated topic pool
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-21]
turn_budget: 60
---

From decision D-110, right after P2-21. The owner's `content:generate --only 2026-12-02 --force` run failed at the prompt stage four times: prompt 7 used the category "cloud" (not in CategorySchema) twice, and prompt 1 was a near-duplicate (0.88) of "Name a programming language that a newcomer could learn" twice. The same error recurred each retry, so the repair feedback is not carrying the validation error, and the avoid-list alone does not stop the model picking the obvious prompt.

## Goal

The prompt stage almost never needs its repair loop: the request carries the allowed categories, the retry carries the exact validation error, and each day is seeded with seven concrete subtopics so the model never free-picks the obvious prompt.

## Read first

- `ops/decisions.md` (D-110 — the three-part fix; D-109 for the two-stage flow it plugs into; D-107 for the P2-20 shape)
- `app/tools/content/src/generate.ts` (draftPromptTextsWithRepair, repairFeedback, the avoid-list request, duplicateRejection, PROMPTS_SYSTEM)
- `app/packages/contracts/src/content.ts` (or wherever CategorySchema lives — the allowed category list)
- `app/tools/content/src/generate.test.ts` (the fake-provider patterns, the stage-1 repair and truncation tests from P2-21)
- `content/staging/` and `content/days/` (the staged and published day data the topic skip reads; private, never published)

## Allowed files

- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts`
- `app/tools/content/src/topics.ts` (new — the curated pool of about 120 topics as data) and `app/tools/content/src/topics.test.ts` (new)
- `app/tools/content/src/cli.ts` (only if the seeding needs a flag or output change)

## Acceptance criteria

- Allowed categories in the request: the prompts call lists the exact category values CategorySchema accepts, so "cloud"-style invalid categories stop at the source. A fake-provider test asserts the category list is present in the request.
- Validation errors fed back: when a drafted prompt fails schema validation (bad category, or any other field), the retry request carries the exact validation error text (sanitised to schema paths and messages, never the whole reply) as the named feedback, so the same error cannot recur blind. A fake-provider test plants an invalid category, asserts the retry carries the error text, and asserts the repaired reply passes.
- Topic seeding: each day is seeded with 7 concrete subtopics, one per prompt slot, drawn deterministically from the curated pool (about 120 topics in the new data file; the draw is seeded by the day id so the same day always gets the same topics). Topics already used by staged or published days are skipped. The prompts request presents the subtopics as the required subjects; the avoid-list and the near-duplicate gate stay exactly as they are.
- Pool test: a test proves the pool supports at least 14 days (98 distinct topics) after skipping the topics used by the currently staged and published days.
- Fake-provider tests: the seeded request shape (7 subtopics, the category list, the avoid-list); the deterministic draw (same day id, same topics; different day ids, different sets); the skip of used topics; the invalid-category retry with the error text fed back.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing either model or the caps, the verify side, publishing any day, the P2-18/P2-19 ids, any key handling.
