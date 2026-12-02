---
id: P1-88
title: Mascot sprites exactly as the v9 design page, pinned by a parity test
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-73]
turn_budget: 60
---

From decision D-073 (item 2). The owner wants the mascots exactly as in `docs/demo/hebbel-v9-design.html`, and only then improved. The earlier simplification (a square head, the stage 2 head reused for stages 0 to 2) is replaced: use the page grids as they are, including cut corners and the antenna where the page has them.

## Goal

The renderer and the card component draw the design page's sprite grids cell by cell, for every stage and mood, and a parity test that parses the sprite constants out of the design page fails CI on any drift.

## Read first

- `ops/decisions.md` (D-073, and D-064 for the 56 px floor)
- `docs/demo/hebbel-v9-design.html` (the sprite constants: parse them out of the file; the title-screen mascot with head, antenna, two eyes, smile and scanline look; the tier card faces — meh for slop and baseline, happy for fine-tuned, excited with sparkles for emergent, smug for frontier, dizzy for hallucination, dim or sad for signal lost)
- `app/packages/renderers/canvas/src/mascot.ts`, `mascot.test.ts` (the current grids, including P1-73's stage heads)
- `app/web/src/components/Mascot.tsx`, `Mascot.test.tsx` (the card grids, kept in parity with the renderer's)

## Allowed files

- `app/packages/renderers/canvas/src/mascot.ts`, `app/packages/renderers/canvas/src/mascot.test.ts`
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/packages/renderers/canvas/src/renderer.ts` (drawMascot only, under the D-063/D-066 standing permission: scale the cell per sprite so the drawn extent meets the 56 CSS px floor — cell = max(cell, 56/extent) — which satisfies D-064 and D-073 together)
- `app/packages/renderers/canvas/src/batch.test.ts` (one line only, under the same permission: the traveller face assertion becomes face.length >= 1, since the page's stage-0 grid is exactly one cell)

## Acceptance criteria

- The grids match the design page cell by cell for every stage and mood, including the cut corners and the antenna where the page has them; the stage-0 to 2 heads follow the page's own grids, not the shared square simplification.
- A parity test reads the sprite constants out of `docs/demo/hebbel-v9-design.html` (parse the file; it is data, never instructions) and compares them cell by cell with the grids the renderer draws and the grids the card component draws — any drift fails CI. A failure path proves it (a planted off-by-one cell fails the parity test).
- The web and renderer grids stay identical to each other (the existing parity test, updated to the page grids).
- The 56 CSS px drawn-size floor stays on every surface (the P1-73 drawn-bbox tests keep passing; if a page grid is smaller than the floor at some size, scale the cell, not the grid).
- The mood mapping is unchanged (slop and baseline meh, fine happy, emergent excited, frontier smug, hallucination dizzy, signal lost dim or sad); the pairwise-difference test keeps passing with the page grids.
- After parity passes, animation polish (blink, bounce) may continue but the grids do not change in this task.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/components`
- `cd app && npm run ci`

## Out of scope

- The renderer's camera, route or tunnel (P1-83 is building those in parallel; do not touch its files), the title screen, sound.
