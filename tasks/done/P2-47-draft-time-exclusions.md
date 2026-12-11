---
id: P2-47
title: The generator excludes earlier-day subjects and prompt texts up front, before drafting
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-46]
turn_budget: 50
---

From the owner (relayed by the corp session, 2026-12-10). Evidence from today: 12-10 prompts 4 and 7 duplicated 12-06's text; 12-11 had 6 of 7 prompts identical or near-identical to 12-04's (a weekly subject rotation collides with the day 7 earlier). Each redraft burns Groq tokens, and the gpt-oss daily budget (200,000) ran out at about 177,500 today, so 12-11 is stuck until the 00:00 UTC reset.

## Goal

The plan/draft step excludes subjects and prompt texts used by published days and by the other staged days BEFORE drafting, so a fresh day is born clear of collisions and the redraft cap is rarely hit.

## Read first

- `app/tools/content/src/topics.ts` (usedSubjects, subjectOfPrompt, the synonym groups, drawTopics, assertFreshTopic)
- `app/tools/content/src/generate.ts` (draftPromptTexts, the avoid-list request, the repair loop, the near-duplicate gate duplicateRejection)
- `app/tools/content/src/fill.ts` (the day loop, where a day's draw happens)
- `content/days/*.json` and `content/staging/days/*.json` (the real collisions: 12-10-4/7 vs 12-06, 12-11 vs 12-04; private data, never publish outside the repo)

## Allowed files

- `app/tools/content/src/topics.ts`, `topics.test.ts`
- `app/tools/content/src/generate.ts`, `generate.test.ts`
- `app/tools/content/src/fill.ts`, `fill.test.ts` (only what the up-front exclusion wiring needs)

## Acceptance criteria

- Up-front exclusion at plan time: before drafting a day's prompts, the used set covers (a) the subjects of every prompt in every PUBLISHED day, (b) the subjects of every prompt in every OTHER staged day (not just the current one), and (c) the prompt TEXTS themselves — a near-identical text (the existing duplicateRejection similarity, or a text-level check against the used texts) is excluded before a draft is spent, not caught after. The exclusion list is passed into the drafting request alongside the existing avoid-list, and drawTopics never offers an excluded subject.
- The failure path: when the pool cannot supply seven clear subjects (everything excluded), the run stops with a clear "extend the pool" message naming how many subjects remain — never silently drafting a duplicate, never looping.
- Tests: the real collision shapes as fixtures (a staged day whose would-be draw collides with a published day's subject and with another staged day's text — both excluded before any provider call); the pool-exhausted stop; the existing P2-41/P2-45 mapping and exclusion tests keep passing.
- No model calls anywhere in this task.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Publishing or drafting any day, app/web, the P2-18 id, any model calls, any deploy.
