---
id: P1-97
title: The "Connection saved." first-run caption
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-78]
turn_budget: 30
---

From decisions D-085 (flag 2) and D-087 (lane A, item 2). The brief's result-cards prose line "Connection saved." is neither in the app nor in D-082's gap list. Decision: build it as the first-run caption — one short line on the first arrival of a first run, never later.

## Goal

On the first arrival of a first run (a fresh player's first scored answer reaching the mascot), the caption "Connection saved." shows briefly; it never shows again on later arrivals or later runs.

## Read first

- `ops/decisions.md` (D-085, D-087), `ops/design-brief-v9.md` (the result-cards prose around line 68)
- `app/web/src/play/PlayView.tsx` (the arrival and the card phases; where a transient caption can mount), `PlayView.test.tsx`
- `app/web/src/play/director.ts` (the arrival event, onSignalArrived), `director.test.ts`
- `app/web/src/play/saved.ts` (the stored state: how to know it is a first run — no finished run and no results)

## Allowed files

- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/play/director.ts`, `app/web/src/play/director.test.ts`
- `app/web/src/play/saved.ts`, `app/web/src/play/saved.test.ts`
- `app/web/src/copy-parity.test.ts` (removing the caption from any exclusion, if it was listed)

## Acceptance criteria

- The caption "Connection saved." (exact string, sentence case) renders once: on the first arrival of a player whose stored state has no results (a first run). It does not render on any later arrival, on any later run, or for a player with any stored result.
- The caption is short-lived (a fixed duration or until the card opens, named in the code as an estimate) and never blocks interaction; Reduce effects removes any motion.
- Tests: the first-run arrival shows it; a second arrival does not; a player with a stored result never sees it (failure paths for each). The copy parity test requires the string in the app.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/play`
- `cd app && npm run ci`

## Out of scope

- The arrival animation and sounds (the arrival port owns them), the result card copy, the renderer.
