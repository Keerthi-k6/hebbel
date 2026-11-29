---
id: P1-34
title: Export the provider adapters from the scoring index
phase: 1
workstream: scoring
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-15]
turn_budget: 20
---

From decision D-032 (and an open follow-up of the P1-07 reviews). The scoring package's index does not export the Groq and Workers AI adapters, so the evaluation runner deep-imports `@hebbel/scoring/src/providers/groq`.

## Goal

Export the provider adapters from the package's public surface and stop the deep import.

## Read first

- `app/packages/scoring/src/index.ts` and `app/packages/scoring/src/providers/`
- `app/tools/eval/` (where the deep import is)

## Allowed files

- `app/packages/scoring/src/index.ts`, `app/packages/scoring/src/index.test.ts`
- `app/tools/eval/**` (only to replace the deep import)

## Acceptance criteria

- The scoring index exports the Groq and Workers AI adapters (and their types), and the index test checks the public names.
- The evaluation runner imports them from `@hebbel/scoring`, with no deep import into `src/`.
- No behaviour change, and no new dependency.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any change to how the providers work.
