---
id: P1-106
title: Tunnel look parity: green phosphor, density, scanlines, the answer tag, the end-of-tunnel mascot, the result mood
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-104, P1-103]
turn_budget: 80
---

From decision D-089 and `ops/reviews/arrival-visual-compare.md` (the side-by-side with four screenshots). The logic port landed; the look did not. This task owns the renderer half: items 1 to 4 and the overview half of item 5.

## Goal

The tunnel and the overview match the reference page's look: the green phosphor palette, the density and the scanline layer, the answer tag following the signal, the mascot visible at the far end of the tunnel, and the overview mascot showing the tier mood at the result instead of the shut-eye face.

## Read first

- `ops/decisions.md` (D-089), `ops/reviews/arrival-visual-compare.md` (the measurable differences)
- `docs/demo/hebbel-terminal.html` (the tunnel colours, the ring and rail counts, the glow strengths, the scanline overlay, the tag element that follows the signal, the end-of-tunnel mascot draw, the mood at the result)
- `app/packages/renderers/canvas/src/tunnel-look.ts`, `tunnel-look.test.ts` (the current palette and FX tables)
- `app/packages/renderers/canvas/src/tunnel/chase-scene.ts` (the painter: rails, rings, the scanline layer if any, where the tag and the end mascot would draw)
- `app/packages/renderers/canvas/src/tiers.ts`, `world.ts` (the overview palette: the lit route and node colours)
- `app/packages/renderers/canvas/src/renderer.ts` (the overview mascot's mood at the result; the arrival mood from P1-100), `renderer.test.ts`

## Allowed files

- `app/packages/renderers/canvas/src/tunnel-look.ts`, `app/packages/renderers/canvas/src/tunnel-look.test.ts`
- `app/packages/renderers/canvas/src/tunnel/chase-scene.ts`, `app/packages/renderers/canvas/src/tunnel/chase-scene.test.ts`
- `app/packages/renderers/canvas/src/tiers.ts`, `app/packages/renderers/canvas/src/tiers.test.ts` (if a test file exists; otherwise the constants are pinned where the tests live)
- `app/packages/renderers/canvas/src/world.ts`, `app/packages/renderers/canvas/src/world.test.ts`
- `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts`
- `app/packages/renderers/canvas/src/tunnel/types.ts` (the tag and end-mascot state only)
- `app/web/src/play/director.ts` (one line only, under the D-063/D-066 standing permission: call r.setBatchTag with the player's typed answer before each playBatch, so the tag shows in the real game)

## Acceptance criteria

- Palette (item 1): the lit route, the tunnel rails and the lit nodes use the reference page's green phosphor colours, read from the page code and pinned by tests to the page values (the cyan constants are replaced in both the chase camera and the overview).
- Density and scanlines (item 2): the ring and rail counts, the glow strengths and the scanline overlay match the page's values, pinned by tests.
- The answer tag (item 3): the player's own answer text draws on a small plate that follows the signal along the tunnel, as the page's tag element does (the text is the player's input, already in the browser — no new data flows; a draw test asserts the tag is painted with the answer text during the flight).
- The end-of-tunnel mascot (item 4): the mascot draws at the far end of the tunnel, small, blinking, visible from the start of the flight (a draw test asserts it paints during the flight, not only at arrival).
- The result mood on the overview (item 5, overview half): at the result the overview mascot shows the tier mood (emergent excited, fine-tuned happy, frontier smug, baseline and slop meh, hallucination dizzy), not the shut-eye blink face; a test pins the mood at the card phase for each tier.
- No regression: the arrival port's tests (the hook order, the timings, the pulse, the pull-back blend) all keep passing; reduced motion keeps its calm behaviour.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers`
- `cd app && npm run ci`

## Out of scope

- The result card's mascot size and text clipping (P1-107, web files), sound, the page shell.
