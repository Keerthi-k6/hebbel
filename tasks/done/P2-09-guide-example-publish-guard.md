---
id: P2-09
title: Publish refuses days that use the guide example answers
phase: 2
workstream: content
model: sonnet
risk: low
autonomy: L2
depends_on: []
turn_budget: 25
---

## Goal

The guide example panel names Pinecone and Qdrant, and the leak check allowlists those strings (D-071). A live day that accepts either as an answer would show the answer on the guide page before the day is played. Make `content:publish` refuse such a day, with a message that says what to do. Builder: the content builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (section 2, steps 3 and 4)
- `app/tools/content/src/publish.ts` (`publishDay`, `loadVerifiedDay`), `app/tools/content/src/pipeline.test.ts` (how publish is tested)
- `app/web/src/layouts/site.ts` and `app/web/src/play/wiring-helpers.ts` (where Pinecone and Qdrant appear), `tasks/todo/P1-18-phase-1-exit.md` (D-071 bullet)
- `app/tools/content/src/paths.ts` (`ContentError`), `app/packages/scoring/src/` (`normalise`)

## Allowed files

- `app/tools/content/src/guide-examples.ts` (new), `app/tools/content/src/guide-examples.test.ts` (new)
- `app/tools/content/src/publish.ts`

If another file is needed, stop and say so.

## Acceptance criteria

1. `guide-examples.ts` exports `GUIDE_EXAMPLE_ANSWERS = ["pinecone", "qdrant"]` (normalised forms, with a comment pointing to D-071 and to the web files that name them) and `findGuideExampleClash(day)`, which returns every `promptId` and answer id whose display or alias normalises, with the scoring `normalise`, to one of those forms.
2. `publishDay` calls it after `loadVerifiedDay` and before writing, and throws a `ContentError` naming the day and prompt (never printing other answers) with the text "the guide example panel names Pinecone and Qdrant (D-071): change the day, or change the guide words first". No bypass flag.
3. Tests: a day with `Pinecone` as a display fails; a day with the alias `QDRANT` (normalised form equal to `qdrant`) fails; a day with `Qdrant Cloud` (different normalised form) passes; a clean day publishes as before; nothing is written to `content/days/` when the guard fires.
4. A test reads `app/web/src/layouts/site.ts` as text and fails if the web allowlist contains an example name that is not in `GUIDE_EXAMPLE_ANSWERS`, so the two cannot drift apart (read-only, no import across packages).

## Checks

- `cd app && npm run ci`
- `cd app && npm run test -- tools/content` (amended by the queue session: the original line `npm run test -- app/tools/content` matches no test files because vitest filters are root-relative from app/, so it always fails; the builder ran the equivalent green and full CI green)

## Out of scope

- Changing the guide copy.
- The verify command (publish is the gate).
