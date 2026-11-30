---
id: P1-100
title: Arrival effects at time zero in the chase scene
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 70
---

Agent: `builder-renderer`. Step 2 of the arrival port (D-086, D-087, `ops/reviews/arrival-compare.md` section 4 step 2; differences 1 to 5 and 17). Renderer only, no contract change. File-disjoint from P1-99 and P1-101. P1-102 and P1-103 depend on it, because all three edit `renderer.ts`.

## Goal

At the moment the signal arrives (t = 0, the end of the flight tween) the tunnel canvas shows what the reference page shows: the mascot with its real arrival face, the hop, the full-screen flash, two spark bursts, the tier ring, and the feed glow. Today these fire about 1220 ms later on the overview, under the tunnel canvas, and the player sees a static face.

## Read first

- `ops/reviews/arrival-compare.md` (sections 1, 2, 3 items 1 to 5, 17, 18)
- `docs/demo/hebbel-terminal.html` (T:610-626 per-tier numbers, T:664-701 faces, T:1633-1697 `mascotAnim`, `paintMascot`, `drawMascot`, T:1680-1686 feed glow, T:1799, T:1886 flash, T:1241-1248 `wburst` and `ringAt`, T:2524-2531 arrival, T:2538-2550 dead end)
- `docs/design/v9-spec.md` (sections 3 to 6: mood per tier, blink, size rule, mascot arrival)
- `app/packages/renderers/canvas/src/renderer.ts` (`runBatch` arrival block near `setArrivalMood`, `reactAtMascot`, `ARRIVE_*`)
- `app/packages/renderers/canvas/src/tunnel/chase-scene.ts` (the mascot billboard block, `createChasePainter`), `tunnel/face-texture.ts`, `tunnel/backend.ts`, `tunnel/types.ts`, `tunnel/canvas-tunnel.ts`, `tunnel/gl-tunnel.ts`, `tunnel/create.ts`, `tunnel/fakes.ts`
- `app/packages/renderers/canvas/src/mascot.ts` (`mascotCells`, `mascotPose`, `Blinker`, read as the source of the pose), `tunnel-look.ts` (`arrivalMood`, `fx`, `lookFor`)

## Allowed files

- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts`, `batch.test.ts`
- `app/packages/renderers/canvas/src/tunnel/chase-scene.ts`
- `app/packages/renderers/canvas/src/tunnel/types.ts`, `backend.ts`, `canvas-tunnel.ts`, `canvas-tunnel.test.ts`, `gl-tunnel.ts`, `create.ts`, `create.test.ts`, `fakes.ts`, `face-texture.ts`, `face-texture.test.ts`
- `app/packages/renderers/canvas/src/mascot.ts`, `mascot.test.ts` (only to export what the billboard needs, no change to the grids or the pose maths)
- `app/packages/renderers/canvas/src/tunnel-look.ts`, `tunnel-look.test.ts` (only if a per-tier number below is missing)
- new files: `app/packages/renderers/canvas/src/tunnel/arrival-fx.ts`, `app/packages/renderers/canvas/src/tunnel/arrival-fx.test.ts` (the tables and the particle, ring, flash and feed state, one job)

No change in `app/packages/contracts`, `app/web`, scoring, game-core or the API. No new package.

## Acceptance criteria

All numbers are the reference's; `T:` lines are in `docs/demo/hebbel-terminal.html`.

- Time zero. The arrival block of `runBatch` starts the effects in the same step that sets the arrival mood and calls `onSignalArrived`, on the tunnel canvas (the chase scene, in its own projection, behind the same camera as the billboard). No effect for this arrival is started on the overview at pull-out.
- Face and hop. The billboard draws the mascot through `mascotPose` with `popT` = the arrival time and `Blinker`, not raw cells. Mood per tier from `arrivalMood` (slop and baseline meh, fine happy, emergent happy strong, frontier smug, dead end dizzy). Hop: squash 0.14 s, hop to 0.52 s with a rise of 1.7 cells, landing spring `settle(k-.52, .2, 19, 5.5)`, total 1.2 s (T:1633-1667). No blink for happy-strong (excited), dizzy, sleep and dim. Under reduce effects no hop, no blink, no accent.
- Size rule (D-064). During the whole hop, squash included, the painted bounding box of the lit cells is at least 56 CSS px wide and tall, with at least two separate dark eye cells and one mouth cell painted (the D-084 check, extended to the billboard). A dizzy face paints its spiral eyes and zigzag mouth.
- Flash. A full-screen fill of `rgba(tier rgb, flash*.5)` with flash = .45 + .3*min(1, bright): slop .58, baseline .64, fine .70, emergent .75, frontier .75 (alpha peak .29 to .38). It decays by `dt/300` per frame (reduced motion `dt/700`), so it is gone in about 170 to 225 ms (estimate).
- Burst 1: at the mascot point, 18 + `fx.sparks` particles (slop 22, baseline 26, fine 30, emergent 36, frontier 46; low quality 12), speed 1.6 + bright*1.6 (slop 2.3, fine 2.9, frontier 3.6; baseline and emergent from the table at T:619-626), size 2.6, life 1300 ms, biased 0.8 toward the camera. Burst 2: 12 green particles `61,255,122` (low quality 6), speed 1.4, size 3, life 1100 ms, bias .5.
- Ring: only when the tier index is 3 or more (fine, emergent, frontier) and not under reduced motion; radius 60*U, 90*U for frontier; life 800 ms. Fine gets a ring (today it gets none).
- Feed glow: the tier-coloured soft glow behind the mascot, alpha `(lvl + .8*feed)*fog`, `feed` = 1 - (clock - popT)/900, decaying over 900 ms from arrival; size `min(minD*1.2, cell*9)`. It replaces the 320 ms flare lift of the billboard glow.
- Dead end at time zero: dizzy face with no hop and no `popT`; the glitch flash `rgb(255,79,216)` at .3; 36 pink and 10 white particles at the head; the kick; no ring. The chromatic split is not part of this task (it needs the shader).
- Pull-out. `reactAtMascot` at pull-out keeps only what the overview needs to show a feed (the link flash, the feed glow state and the overview mascot's hop), and emits no burst, no ring and no shake. The arrival owns them. The 400 ms dead-end shake moves to arrival as the kick.
- Reduce effects, low quality and the 2D fallback: every effect has a calm variant as in the reference (no ring, no hop, 6 or 12 particles, slower flash), and the 2D tunnel and the GL tunnel both draw the effects.
- Unchanged: the order of the hooks, `onSignalArrived` at t = 0, the ARRIVE_FLARE_MS, ARRIVE_HOLD_MS and ARRIVE_HOLD_FAIL_MS constants, the pull-out start (report items 14 and 15 are out of scope), the weights, neuron levels and the end state, scoring and the published state.

## Checks

Tests use the file's `ManualClock` with `clock.until` and a fake tunnel; one frame is the clock's fixed step, stated once in the test. Every offset is in ms from the frame in which `onSignalArrived` is called, and passes within one frame.

- Event order at t = 0: mood set, `onSignalArrived`, flash, burst 1, burst 2, ring (when due), `popT` set, all within the same frame (offset 0 to 1 frame). None of these is started at the pull-out phase (a test that scans the draw log for the pull-out frames and finds no new burst or ring).
- Parity table test in `arrival-fx.test.ts`: for every tier, the burst count, speed, flash value, ring on/off and ring radius equal the reference table above, value for value, with the T: line in a comment; a test fails if the table loses a tier (failure path).
- Hop curve test: `mascotPose` output at offsets 0, 140, 520, 900 and 1200 ms from `popT` equals the reference formula's values (hand-computed in the test from T:1633-1667) within 0.001; at 1200 ms the pose is at rest.
- Feed glow: alpha at offsets 0, 450 and 900 ms equals `(lvl + .8*feed)*fog` for the same inputs; at 900 ms the feed term is 0.
- Flash: alpha at the first frame equals `flash*.5` per tier; it is under 0.01 after 300 ms (700 ms reduced).
- Ring and burst lifetimes: ring gone at 800 ms, burst 1 particles gone at 1300 ms, burst 2 at 1100 ms (estimate of frame quantisation: one frame).
- Faces: the face handed to the tunnel at offset 0 equals `mascotCells(mood, strong)` for every tier and the dead end; the D-064 bounding box and eye and mouth cell counts hold at offsets 0, 140, 520 and 1200 ms for every tier.
- Calm variants: reduced motion, reduce effects and low quality each match the reference variant; the ring is absent in reduced motion; no hop under reduce effects.
- Dead end: pink flash `rgb(255,79,216)` .3, 36 pink + 10 white particles, no ring, no hop, face dizzy, all at offset 0.
- A renderer without WebGL (2D path) draws the same effects as the GL path (`canvas-tunnel.test.ts`).
- Existing tests that must change, and only these: `batch.test.ts` (reaction at pull-out, the dead-end hold, particle and ring counters), `canvas-tunnel.test.ts`, `renderer.test.ts` where it counts rings at pull-out.
- No file under `app/packages/scoring`, `app/packages/game-core`, `app/api` or `app/packages/contracts` changes (the "no unfair behaviour change to scoring" check).
- `cd app && npm run test -- renderers`
- `cd app && npm run ci`
- Corp session visual check (not run by the queue): play the same answer and tier (common, emergent, frontier, hallucination) on `docs/demo/hebbel-terminal.html` and on the real game side by side, Follow the signal camera, speed 1, and compare frame by frame over the first 1.5 s after arrival: the face change, the hop, the flash, the two bursts, the ring (fine, emergent, frontier) and the glow decay. Record the result as the next entry in `ops/decisions.md`.

## Out of scope

- The reverse pulse, the connect-back sounds and the contract hooks (P1-101, P1-102).
- The camera pull-back (P1-103), the pull and trace start offsets (report items 14, 15), the flight dead-end ease (item 18), per-neuron effects during the flight (item 12), the chromatic split on a dead end.
- The sound at arrival (P1-99), the mascot sprite grids, `app/web/src/components/Mascot.tsx`.
