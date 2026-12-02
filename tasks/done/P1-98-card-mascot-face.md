---
id: P1-98
title: The result-card mascot wears its face at stages 0 and 1
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-94]
turn_budget: 30
---

From decisions D-085 (flag 1) and D-087 (lane A, item 3). P1-94 gave the play scene mascot a tiny face at stages 0 and 1 (the v9 page's own grids there are a single cell and a mouthless head); the result-card mascot still renders a solid green square at stage 0. Decision: give the card the same small face, consistent with the scene, and record it as a parity deviation with its reason (D-048 and D-059b: a face at every stage).

## Goal

The card mascot shows two separate eyes and a mouth at stages 0 and 1, matching the scene's tiny face, with the parity test's deviation recorded.

## Read first

- `ops/decisions.md` (D-085, D-087, D-084 for the scene fix)
- `app/packages/renderers/canvas/src/mascot.ts` (tinyFaceCells and mascotDrawCells from P1-94 — the pattern to mirror)
- `app/web/src/components/Mascot.tsx` (the card grids and the tight viewBox), `Mascot.test.tsx` (the parity test and its allowlist mechanism)
- `app/web/src/components/ResultCard.tsx` (the card mascot mount, read only)

## Allowed files

- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`

## Acceptance criteria

- The card mascot at stages 0 and 1 draws two separate dark eye cells and a mouth cell (the same tiny-face approach as the scene: eyes shut for blink/sleep/dim, half-open mid-blink), scaled into the tight viewBox so the drawn size stays at or above the 56 CSS px floor; stages 2 to 4 are unchanged.
- The parity test records the deviation: the page grids at stages 0-1 are faceless by design; the app draws the tiny face over them per D-085, with the reason in the allowlist entry (D-048 and D-059b: a face at every stage). The parity comparison for stages 2-4 stays exact.
- Tests: the card face at stages 0 and 1 for every mood and blink (two separate eyes, one mouth), the shut/half-open blink behaviour, the unchanged stages 2-4, and failure paths (reverting to the bare page grid fails the face test).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components`
- `cd app && npm run ci`

## Out of scope

- The scene mascot (P1-94's), the renderer, the arrival animation, the card copy.
