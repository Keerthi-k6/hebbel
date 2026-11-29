---
id: P1-73
title: Mascot fix: v9 sprites, a readable face at every stage, at least 56 CSS px drawn
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-68, P1-70, P1-71]
turn_budget: 90
---

From decisions D-064 (the mascot fix spec, answered) and D-065 (items 1 and 4: the v9 design page is the design source and its sprites and faces replace the P1-68 sprites). The visual check after the P1-68 merge found the mascot about 20 by 10 CSS px on the overview for a new player, reading as three green bars, with a readable face only from stage 3. Source: the mascot functions in `docs/demo/hebbel-v9-design.html` (`mascotCells`, `mascotSVG`, the `.pixel-station` title mascot) and the mascot lines in the result-cards table of `ops/design-brief-v9.md`.

Where the v9 page's own early-stage grids conflict with D-064, D-064 wins: the page's stage 0 is a single cell and its stage 1 a 3 by 3 head, and neither meets the answered fix spec. Keep the v9 faces and mood set; re-grid the early stages so every stage is already a face.

## Goal

The mascot shows a head with two separate eyes and a mouth from stage 0, is drawn at least 56 CSS px wide and tall on the overview, on the result card and in the tunnel at every stage and at every tested viewport width, and keeps the v9 mood faces. No contract changes.

## Read first

- `ops/decisions.md` (D-064, D-065), `CLAUDE.md` (copy style, human gates)
- `docs/demo/hebbel-v9-design.html` (the `mascotCells` and `mascotSVG` functions, the mood switch, `.pixel-station`, `#titleMascot`)
- `ops/design-brief-v9.md` (the result-cards table: the mascot line per tier)
- `app/packages/renderers/canvas/src/mascot.ts`, `mascot.test.ts` (the current sprite and grid tests)
- `app/packages/renderers/canvas/src/layout.ts`, `layout.test.ts` (`mascotCellSize`, `MASCOT_BOOST_*`, the P1-56 distance rule)
- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts` (how the overview mascot is drawn, the fake surface patterns)
- `app/packages/renderers/canvas/src/tunnel/` (the arrival mascot, `fakes.ts`)
- `app/web/src/components/Mascot.tsx`, `Mascot.test.tsx`, `app/web/src/components/ResultCard.tsx` (the card mascot)

## Allowed files

- `app/packages/renderers/canvas/src/mascot.ts`, `app/packages/renderers/canvas/src/mascot.test.ts`
- `app/packages/renderers/canvas/src/layout.ts`, `app/packages/renderers/canvas/src/layout.test.ts` (the mascot cell size and boost constants only; the network fit stays as P1-70 left it)
- `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts` (the overview mascot drawing only)
- `app/packages/renderers/canvas/src/tiers.ts` (the tier-to-mood mapping only, if it changes)
- `app/packages/renderers/canvas/src/tunnel/` (every file in it, the arrival mascot size and face)
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/web/src/components/ResultCard.tsx` (the mascot size prop only: one line plus a comment, as in D-062)

## Acceptance criteria

- Face from stage 0: at every stage 0 to 4 the sprite grid has a head of at least 5 by 5 cells, two separate eye cell groups (disjoint, with at least one head cell between them) and at least one mouth cell. A grid test asserts this per stage; its failure path fails against the merged P1-68 grids (stage 0 is a 2 by 2 body there), so the test is proven to catch the bug D-064 describes.
- Drawn size, not base size: a test renders the mascot to a fake surface (the existing fake-canvas pattern) at stages 0, 1, 2 and 3, for viewport widths 360, 412 and 1440, and asserts the drawn bounding box of the mascot's cells is at least 56 CSS px wide and at least 56 CSS px tall in every combination. The test measures the drawn cells, never only the base cell size — that is the exact hole the P1-56-era test left open. Failure path: the test fails if the drawn size is computed from the un-boosted cell size.
- Two separate eyes at every stage: a grid test asserts the two eye cell groups are disjoint at every stage and mood (no merged eye bar), including the blink variants.
- Same size and face everywhere: the card mascot (`app/web/src/components/Mascot.tsx`) and the renderer produce the same cells for the same stage, mood and blink (a parity test compares the web grids to the renderer grids for every stage and mood, naming any allowed difference). The drawn mascot is at least 56 CSS px on the result card in the sheet layout and in the tunnel at arrival, at 360, 412 and 1440 wide (a static-render test measures the card svg; a fake-surface test measures the tunnel arrival frame).
- v9 faces: the mood set and expressions follow the v9 page (listen, think, joy, excited, smug, meh, dizzy, sad, dim, sleep, with the excited face as the strong happy). The P1-68 pairwise-difference test keeps passing: every pair of moods differs in more than the threshold it names.
- No regressions: no dark disc at tunnel arrival (the P1-68 test keeps passing), the mascot stays attached past the output layer (the P1-56 distance rule), the stage thresholds and the voices are unchanged, and `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/components`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core (the arrival mascot size and face only), the frozen contracts (a needed change goes through `ops/reviews/contract-change-<n>.md`, never a direct edit), Playwright (parked, needs a package install), the Training Party and public rankings backend, the title screen (P1-74), the result card copy (P1-78), sound (P1-82). The corp session's real-browser visual check afterwards is the queue session's job, not this task's.
