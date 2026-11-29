---
id: P1-55
title: Mascot with its face, moods, size and link to the network
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-14, P1-40, P1-47, P1-54]
turn_budget: 110
---

Agent: `builder-renderer` (or `builder-ui` if no renderer agent exists). From the owner's findings: the pixel is a tiny faceless green square everywhere (overview, tunnel, result card), floating alone with no link to the network. The approved look is the v8 mascot with its face and moods. Must land before P1-56 (both edit the renderer).

## What the assistant found (read before you start)

- The face and mood drawing path is not missing and not misrendered. `app/packages/renderers/canvas/src/mascot.ts` ports v8's `mascotCells` faithfully, including v8's stage 0, which is one cell: `if(stage === 0){ R(4, 4, 1, 1, G); return out; }`. Stage 1 has eye slits only, with no moods. Faces and moods exist only from stage 2.
- Why the owner sees a dot: a new player has 0 B, which is stage 0. The v8 demo starts at 1750 B (stage 2) and never showed stage 0. In the real game the stage comes from the saved total and the director changes it only at the end of an epoch (`play/director.ts`, the `stage` view field), so the whole first day, 7 prompts, is a dot on the overview, on the cards (`components/Mascot.tsx` is the same port) and in the tunnel. Stage 1 starts at 1 B and stage 2 at 500 B (`STAGE_AT = [0, 1, 500, 2000, 6000]`), so the moods stay invisible for days.
- The tunnel's "black hole" is the traveller drawn in `tunnel/shader.ts` (a square body with two eyes as black cells), a separate drawing from the mascot, and `tunnel/canvas-tunnel.ts` has its own.
- Genuinely missing: v8 adds edges from every output neuron to the mascot (`addEdge(5, layers[4][a], mNode)`, v8 line 783), so the mascot is attached to the network. The real renderer builds edges only between topology layers (`buildNetwork`), so nothing is drawn to the mascot. Also not ported: v8's `mascotBoost()`, which draws the overview mascot 1.7 times larger in portrait (1.15 in landscape) so the face reads; the real size is `mascotCellSize`, at most 9 px a cell, times about 0.9.

## Goal

The mascot reads as the v8 character everywhere: it has a face and its moods at every stage, it is big enough to read on a phone and a laptop, it sits attached to the network's output layer by visible connection lines, and the tunnel's traveller and the result card use the same face.

## Read first

- `ops/decisions.md` (D-032b, D-034, D-036, D-038, D-039, D-040)
- `docs/10-locked-theme.md` (the pixel mascot)
- `docs/demo/hebbel-v8-fly-through.html` (`mascotCells`, `mascotAnim`, `mascotBoost`, `worldScale`, `drawMascot`, `addEdge(5, ...)`)
- `app/packages/renderers/canvas/src/mascot.ts`, `renderer.ts` (`drawMascot`, `paintMascot`, `buildNetwork`, `draw`, `devShowExpressions`), `tunnel/shader.ts`, `tunnel/canvas-tunnel.ts`, `world.ts` (`mascotScale`)
- `app/web/src/components/Mascot.tsx`

## Allowed files

- `app/packages/renderers/canvas/src/**`
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/web/src/play/director.ts`, `app/web/src/play/director.test.ts` (only the stage logic for growth during the day)

## Acceptance criteria

- Decided by the owner (D-048, Q1): the mascot shows a face at every stage, including the one-pixel stage a new player starts with, and the stage may grow during the day, not only at the end of an epoch. The task is no longer held at L0.
- Face at every stage: for every stage 0 to 4 and every mood, `mascotCells(stage, mood)` returns two eyes, plus a mouth for every mood that has one in v8 (all but `sleep` and `dim` show a mouth or mood mark). The body shapes stay readable and the five stages differ in silhouette: stage 0 becomes a small body with a face (not one cell), and growth still reads as a bigger body, a sprout at stage 3 and a crown at stage 4. The builder proposes the stage 0 and 1 shapes and the owner approves them from the expression sheet (see the manual step). Thresholds and game-core are not touched.
- Moods and animations as v8: awake, listen, think, happy (with sparkles for a strong tier), smug, meh, dizzy, sad, dim and sleep, with blink, hop on arrival, wobble, droop and sway, and all of them off under reduced motion. Existing `mascot.test.ts` keeps passing.
- Parity: a test checks that the card mascot (`components/Mascot.tsx`) and the renderer's `mascotCells` return the same cells for every stage and mood (the two use different mood names, so the test maps `idle` to `awake`, `listening` to `listen`, and so on). If the renderer package cannot be imported from the component test, export `mascotCells` from the package index.
- Size: the overview mascot is drawn at about 1.7 times the current size in portrait and about 1.15 times in landscape, with the boost easing back to 1 as the view goes into the tunnel, as in v8. These are estimates; the numbers are named constants and the owner tunes them. A test asserts that the cell size at 412 by 915 is at least 1.5 times today's (9 px at most) and that the whole mascot, with its hop room, stays inside the free area at every stage.
- Link: every output neuron is joined to the mascot by a connection line drawn like the other connections (same brightness rule, weight taken from the neuron's learned level, no new data in the contract). The lines brighten when the signal arrives and in the first backward wave. They are renderer-local decoration: `EdgeRef` lookups, `getEdgeWeight`, the `BatchPlan` and the hooks are unchanged, and the existing conformance tests pass. A test counts one link per output neuron and checks they are drawn at rest.
- Tunnel: the traveller at the vanishing point shows the same face as the overview mascot at the current stage and mood (thinking while the signal flies, then the arrival mood), growing as it is approached, with no black hole. The shader and the 2D fallback agree. A test covers the 2D fallback; the shader gets a test on its source or uniforms, as the existing shader tests do.
- Growth during the day (D-048, Q1): the stage the director shows is `stageFor(base total + today's points so far)`, not only the saved total, so a threshold crossed on prompt 3 grows the mascot on prompt 3. `stageFor` comes from game-core and the thresholds are not touched. The growth plays once, after the pull-out of the answer that crossed it and before its card: `setMascot` with the new stage and `evolving: true` (the hop, the burst and the world fade the renderer already has), and the card, the status bar and the tunnel traveller use the new stage from then on. The epoch end celebrates a growth only when that growth has not been shown already, so no stage change plays twice. A reload keeps the stage the saved totals and today's answers give. Tests (director, fake renderer): crossing a threshold on answer 3 calls `setMascot` with the new stage once; a day with no crossing never does; a growth on answer 7 plays at the epoch end and not twice; a hallucination never grows the mascot; replaying a batch does not replay the growth.
- Dev sheet: `devShowExpressions` shows every mood at every stage (a 5 by 10 grid, scrolled or paged on a phone) so the owner can approve the faces.
- No `any`, no new dependency, `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/components/Mascot`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): on a phone-size browser (412 by 915) open the dev expression sheet and the real game as a new player. The pixel must have a face on the first prompt, in the tunnel and on the result card, and must be connected to the network at the output. Approve or send back the stage 0 and 1 shapes.

## Out of scope

- Fitting the network to the screen, the position of the mascot relative to the layers and the result card layout (P1-56).
- Any game-core change (thresholds, the stage in the saved totals): the saved `totals.stage` still updates at the end of the day, and the mid-day stage is derived on screen.
- Sound (P1-58), any change to the frozen contracts.
