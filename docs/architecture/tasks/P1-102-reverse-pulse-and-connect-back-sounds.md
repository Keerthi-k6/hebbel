---
id: P1-102
title: Reverse pulse from the mascot to the input, with its sounds
phase: 1
workstream: renderer
model: opus
risk: medium
autonomy: L1
depends_on: [P1-99, P1-100, P1-101]
turn_budget: 90
---

Agent: `builder-renderer` for the renderer part, then `builder-ui` for the director part in the same branch (one task, one branch, renderer first). Model note: opus because it ports a timed effect across a frozen contract, the renderer and the director at once; a lower tier is a fair try if the owner prefers. Step 3 (second half) and step 4 of the arrival port (D-086, `ops/reviews/arrival-compare.md` section 4 steps 3 and 4; differences 8, 9, 10, 16). It uses the hooks of `ops/reviews/contract-change-5.md`, applied by P1-101.

## Goal

The connect-back plays as the reference page does: one eased pulse runs from the mascot to the input along the reversed path, with a ring, sparks and a rising note at each neuron. A dead end fizzles with its cue. A success ends with the tier chord. The per-layer waves that stand in for it today are gone, and the director plays the sounds from the new hooks.

## Read first

- `ops/reviews/contract-change-5.md` (the hook semantics are the spec) and `app/packages/contracts/src/renderer.ts` (from P1-101)
- `ops/reviews/arrival-compare.md` (sections 1, 2, 3 items 7 to 10 and 16, section 4 steps 3 and 4)
- `docs/demo/hebbel-terminal.html` (T:2296-2326 `TRACE_FX`, `tracePos`, `drawTrace`, `traceNode`; T:2336-2376 the trace loop of `revealConnection`; T:2127-2128, T:2182-2192 the neuron, chord and dead-end notes; T:2038-2077 the active edges incl. the mascot edges)
- `app/packages/renderers/canvas/src/renderer.ts` (`runBatch` step 4: pull-out, per-layer waves, `BACK_*` constants, `hook()`, `buildRoute`, `reactAtMascot` as P1-100 leaves it)
- `app/packages/renderers/canvas/src/tunnel/easing.ts` (no `easeSine` yet), `timeline.ts`
- `app/packages/renderers/conformance/src/checks.ts`, `app/packages/renderers/canvas/src/conformance.test.ts`
- `app/web/src/play/director.ts` (`batchAudio` as P1-99 leaves it), `audio-cues.ts` (`neuron` cue, `neuronPan`, read only), `app/web/src/audio/palettes.ts` (ladders, read only)
- `app/web/src/play/harness.ts`, `app/web/src/lab/fakeRenderer.ts` (fakes that emit hooks, read only)

## Allowed files

- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts`, `batch.test.ts`, `conformance.test.ts`
- `app/packages/renderers/canvas/src/tunnel/easing.ts`, `app/packages/renderers/canvas/src/tunnel/easing.test.ts` (only to add `easeSine`)
- new files: `app/packages/renderers/canvas/src/trace.ts`, `app/packages/renderers/canvas/src/trace.test.ts` (the `TRACE_FX` table, the trace path, the pulse position and the node schedule, one job, no drawing side effects)
- `app/packages/renderers/conformance/src/checks.ts`, `checks.test.ts` (one optional check, skipped for a renderer that does not implement the hooks)
- `app/web/src/play/director.ts`, `app/web/src/play/director.test.ts`
- `app/web/src/play/neuron-gain.test.ts` (only if its hook-order assertions change)

No change in `app/packages/contracts` (the hooks exist from P1-101), `audio-cues.ts`, `app/web/src/audio/`, `app/web/src/lab/`, scoring, game-core or the API. No new package.

## Acceptance criteria

All numbers are the reference's; `T:` lines are in `docs/demo/hebbel-terminal.html`.

Pulse
- The per-layer waves of step 4b (the `backOrder` and `waves` loop, `BACK_LAYER_MS`) are replaced by one pulse that runs from the mascot point to the input (success) or from the dead neuron to the input (dead end) over the reversed path. The path starts at the mascot point that `buildRoute` already returns; a success has `count` = 6 on the default topology and a dead end `count` = 3 (reference `seq = [null, ...path.reverse()]`, T:2338).
- The pulse position is `easeSine` over `segMs * segs` (slow at both ends, fast in the middle). `segMs` by tier: slop 280, baseline 250, fine 230, emergent 210, frontier 200; dead end 320 with 2 segments. Reduced motion uses `segMs` 220 (T:2336).
- Sprite: soft glow, white core and a 6-step tail; none in low quality or reduced motion. A dead end flickers (`flickAt(.8, 3)`, T:2336-2356).
- The edges of the path draw in as the pulse passes (`p` over `segMs*1.1`, `w` over `segMs*1.3`, `flash` over `segMs*1.8`) and the nodes take the tier colour. The pull-out cross-fade is unchanged in this task (P1-103).
- At the start (index 0) and at each neuron reached: a ring and sparks. Ring radius and spark count by tier: slop 16/3, baseline 22/5, fine 28/7, emergent 34/10, frontier 42/14 (units `U`); the mascot start uses `TRACE_FX.ring*U` and `1 + size` sparks at speed 1.2, life 600 ms. Reduced motion: no ring and no sparks per node.
- End state, as a rule (no golden): after `onBackwardDone` every weight delta has landed exactly at its `to`; each neuron's `level` gain equals the current per-layer touch rule (`n.level = min(1, n.level + style.weight*.4)` once per layer the neuron sits on, `act` = 1, `tint` = tier); the rest state, the learned route colour and the cleared edges are exactly what step 4b leaves today. Dead end: no weight or level gain on a layer the pulse did not reach, as today.

Hooks (contract change 5)
- `onTraceNode(index, count, pan)`: once per point reached, strictly increasing, index 0 at the pulse start, `pan` from the point's horizontal screen position in -1 to 1 (0 with no scene). Success: all 6 indices. Dead end: indices 0 and 1 only, the last index is never called (T:2364).
- `onTraceFizzle()`: dead end only, once, when the eased pulse position passes 55 percent of the segments (T:2364: `TB.t > 1.1` of 2), then the pulse alpha falls to 0 over 520 ms.
- `onTraceDone()`: once per batch with a trace, after the last node and any fizzle, before `onBackwardDone`. Success: when the pulse reaches the input; the edges flash to at least .45 and fade over 900 ms, and the pulse alpha falls over 420 ms (T:2367-2371).
- Reduced motion, fast mode and no tunnel: every hook still fires once, in order, possibly together. A cancelled batch makes no further calls. A hook that throws does not stop the batch (extend `hook()` to the new signatures). `onBackwardDone` still fires once, last.

Director
- `onTraceNode(index, count, pan)` plays `cue("neuron", {index, tier: plan.tier, pan})`. A dead end uses the falling ladder through the tier `hall` as the existing `neuron` cue does (784.0, 659.3, 587.3 Hz muffled, level `P.note*.85`, decay `P.decay*.7`). The audio queue's 70 ms spacing does the work; the director assumes no spacing.
- `onTraceFizzle` plays `cue("deadend")`. `onTraceDone` plays `cue("chord", {tier})` when the plan reaches the output, and nothing for a dead end.
- Fallback with a once-per-batch guard (from P1-99): if `onTraceDone` (success) or `onTraceFizzle` (dead end) did not fire for the batch, the chord or the dead-end cue plays at `onBackwardDone`; if it already played, `onBackwardDone` plays nothing. A renderer that never calls the trace hooks still plays its chord, late, and no per-neuron notes (a director test with a fake renderer that only emits the old hooks).
- The chord keeps its meaning: it sets `lastChord`, but the arrival voice is long past (P1-99), so nothing is ducked at arrival.
- No change to scoring, points, stage or the published state (a director test asserts the published values for a batch are identical to those before the task, same fixtures).

Conformance
- One optional check of the order and counts of the trace hooks (nodes strictly increasing, fizzle only for a dead end, done once, all between arrival and `onBackwardDone`), skipped for a renderer that does not implement them, with a passing and a failing fake in `checks.test.ts`.

## Checks

Tests are deterministic: `ManualClock` and `clock.until` for the renderer (one frame is the clock's fixed step, stated once in the test), a fake renderer and a fake audio with a logical clock for the director. Offsets below are in ms from the first trace node (index 0), not from arrival, because the pull-start and trace-start offsets are not in this task. They pass within one frame.

- Node schedule parity in `trace.test.ts`, from `acos(1 - 2k/5)/pi * segMs * 5`:
  - slop: 413, 610, 790, 987, 1400
  - baseline: 369, 545, 705, 881, 1250
  - fine: 339, 501, 649, 811, 1150
  - emergent: 310, 458, 592, 740, 1050
  - frontier: 295, 436, 564, 705, 1000
  - dead end (320 ms segments, 2 segments): index 1 at 320; fizzle at 340 (`acos(1 - 1.1)/pi * 640`, estimate to the ms)
  The table is also computed in the test from the formula, and the two must agree (failure path: a changed `segMs` fails).
- Success: `onTraceNode(5)` and `onTraceDone` land in the same frame, in that order, at `segMs * 5` (fine 1150).
- Order in a full batch: `onRouteLaid`, `onSignalArrived`, `onTraceNode(0..5)`, `onTraceDone`, `onBackwardDone`, for every tier, both camera modes, fast mode, reduced motion and no tunnel. Dead end: `onTraceNode(0)`, `onTraceNode(1)`, `onTraceFizzle`, `onTraceDone`, `onBackwardDone`, with no `onTraceNode(2)`.
- Cancel: a newer `playBatch` mid-trace stops all calls; no `onTraceDone` and no `onBackwardDone` for the cancelled batch. A throwing `onTraceNode` does not stop the batch (failure path).
- `count` and `index` ranges: 6 and 0..5 for a success on the default topology, 3 and 0..1 for a dead end in layer 2; `pan` within -1 to 1 for every call; 0 with no scene.
- Pulse maths: the position at the node times above equals the point's path position within 0.001; the position at the start and the end is 0 and 1 and the speed there is below the mid-run speed (slow, fast, slow).
- End state: every delta at `to`; neuron levels and `act` as the rule above; rest state matches the old step 4b (the assertions the old per-layer wave tests held that still apply stay, rewritten where they named waves).
- Existing tests that must change, and only these: `batch.test.ts` (phase order, the state at `onBackwardDone`, layer hooks, hook order at every speed and both cameras), `renderer.test.ts` (phase `backward`), `conformance.test.ts`, `director.test.ts` (order boing, voice, notes, chord; dead end; strong tiers).
- Director: order success `neuron(0..5)` then `chord` at the done offset, with `chord` after the sixth neuron call; dead end `neuron(0)`, `neuron(1)`, `deadend` at the fizzle offset, then no chord. The fallback test both ways (hooks fired: chord once; hooks not fired: chord once at `onBackwardDone`). The epoch-end order from P1-99 still holds: batch chord, then growth chord and voice.
- No file under `app/packages/scoring`, `app/packages/game-core`, `app/api` or `app/packages/contracts` changes.
- `cd app && npm run test -- renderers web/src/play`
- `cd app && npm run ci`
- Corp session visual check (not run by the queue): play the same answer and tier (common, emergent, frontier, hallucination) on `docs/demo/hebbel-terminal.html` and on the real game side by side with sound on, and compare the connect-back after the pull starts: the pulse leaves the mascot, one ring, sparks and a rising note at each neuron, the chord at the end for a success, the muffled falling notes and the fizzle cue for a dead end, and the wires staying lit. The real game starts the pulse about 285 ms (estimate, report item 15) later than the page, until the timing task. Record the result as the next entry in `ops/decisions.md`.

## Out of scope

- The camera pull-back (P1-103), the pull start and trace start offsets (report items 14 and 15), the forward note count and pan, the whoosh, the thinking bloops (items 11, 19, 20).
- Keep the pull and trace start as named constants so a later timing task can change them without touching the pulse.
- `audio-cues.ts`, the audio engine and palettes, the mascot sprites, the contracts.
