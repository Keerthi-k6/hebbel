---
id: P1-42
title: v8 answer sequence in playBatch (tunnel, arrive, pull-out reveal, dead end)
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-41]
turn_budget: 100
---

Agent: `builder-renderer`. From D-032b, D-038 and D-039. Runs after P1-41, alone in the canvas package.

## Goal

Implement `playBatch(plan, hooks)` and `playEpochEnd` in the canvas renderer in the order the owner confirmed in D-032b, using the tunnel module from P1-41, so a scored answer plays as the v8 fly-through.

## Read first

- `ops/decisions.md` (D-032b, D-034, D-038, D-039)
- `docs/demo/hebbel-v8-fly-through.html` (`promptStep`, `revealConnection`, `buildRoute`, `flightPose`, the `FX` table, `settle` and the mascot reactions). Read the timing and the camera paths. Do not copy its demo data or its own planner.
- `docs/architecture/contracts/renderer.ts` (`BatchPlan`, `BatchHooks`), `app/packages/game-core/src/network/plan.ts` (what the real plan holds)
- `app/packages/renderers/canvas/src/` (as left by P1-41) and `app/packages/renderers/conformance/src/`

## Allowed files

- `app/packages/renderers/canvas/**`
- `app/packages/renderers/conformance/**`

## Acceptance criteria

- Order of one scored answer (D-032b), each step tested against a fake clock:
  1. Straight into the tunnel from inside the input neuron `plan.path[0]`. No overview and no lit route beforehand.
  2. The route lights ahead of the camera, layer by layer, along `plan.activeEdges`. `onRouteLaid` fires when the last layer is lit. Only then do the signal and the camera rush down `plan.path`. Route and signal never move at the same time.
  3. Arrival at the mascot feeds it. The mascot reacts to `plan.tier` (happy, smug or meh). `onSignalArrived` fires here.
  4. Only then the view pulls out to the whole network, and the new connection draws itself in, thicker and brighter, with the backward wave. The renderer applies `plan.weightDeltas` itself during this step, and the result stays. `onBackwardDone` fires when it finishes, and `playBatch` resolves right after.
- Before step 4 the overview shows the old connection. The game layer calls `setNetwork` with the old state before `playBatch` and with the new state after `onBackwardDone`; a test checks that the renderer's own drawing already matches the new state at that moment, so the later `setNetwork` causes no visible jump.
- Hallucination (`plan.reachesOutput` false): the tunnel ends in the dead neuron `plan.deadNeuron`, the signal breaks apart, the camera stalls, the mascot is dizzy, `onSignalArrived` fires at the dead end, and the pull-out shows the weakened connection (D-038).
- Tier sets width, brightness, speed and flares through the look table from P1-41. Fast mode (`setSpeed` about 3) and skip (very large) still fire the hooks in order. Reduced motion plays the short simple version without shake or flares.
- Cameras: first person is the default. A chase camera exists as a dev-only option on the concrete renderer (`createRenderer({ camera })` or a setter), not on the `SceneRenderer` interface.
- A second `playBatch` while one is running rejects with an `Error`. `dispose()` during a batch stops it cleanly with no unhandled rejection and no timers left.
- `playEpochEnd` plays the evolution celebration when `stageAfter` is higher than `stageBefore`, and otherwise a short settle.
- Frame pacing: all motion uses elapsed time, and `onFrameStats` keeps reporting during a batch. The dev debug getter from P1-41 keeps working.
- The conformance kit checks the hook order and the one-batch-at-a-time rule, and passes for the canvas renderer.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): play each tier and a hallucination at 390 by 844 with touch emulation, with and without WebGL, and attach screenshots or a short screen recording (D-009, D-019).

## Out of scope

- Further tunnel motion polish (D-039).
- The interface, the API client and the game loop (P1-14 and its dependencies).
