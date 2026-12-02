---
id: P1-21
title: Package index exports and lockfile refresh
phase: 1
workstream: core
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-03, P1-05]
turn_budget: 40
---

Created from owner decision D-008 (`ops/decisions.md`).

## Goal

Make `@hebbel/game-core` and `@hebbel/scoring` importable from other packages, and bring the lockfile in line with their dependencies.

## Read first

- `ops/decisions.md` (D-008)
- `app/packages/game-core/src/index.ts`, `app/packages/scoring/src/index.ts`

## Allowed files

- `app/packages/game-core/src/index.ts`
- `app/packages/scoring/src/index.ts`
- `app/packages/game-core/package.json`, `app/packages/scoring/package.json`
- `app/package-lock.json`
- `app/packages/game-core/src/index.test.ts` and `app/packages/scoring/src/index.test.ts` (D-015)
- `app/packages/renderers/canvas/package.json` (declare the `@hebbel/contracts` workspace dependency, like the other packages do) (D-015)

## Acceptance criteria

- Each package index re-exports every public module (game-core: network, round, state, share; scoring: normalise, match, and anything P1-06 has merged).
- Each package's `package.json` declares its `@hebbel/contracts` dependency, and `app/package-lock.json` is refreshed for exactly those entries.
- A test per package imports the public names from the package root and checks they are defined.
- If the scoring index already re-exports its modules (P1-06), leave it as it is.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any behaviour change. The `sound` default (D-011) and other product questions.
