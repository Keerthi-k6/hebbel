---
id: P1-59
title: One sound per neuron connection, in step with the renderer
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L0
depends_on: [P1-58]
turn_budget: 60
---

Agent: `builder-ui`. Held at L0 until the owner answers question Q3. Raise `autonomy` to L1 only after the gate below is met.

## Gate

The frozen `BatchHooks` has three hooks (`onRouteLaid`, `onSignalArrived`, `onBackwardDone`) and none says when a layer lights, so a note per connection cannot be in step with the picture. Q3 asks the owner to pick one:

1. Recommended: contract change 4, an additive optional hook `onLayerLit?(layer: number, layerCount: number): void`. The planner then writes the proposal approval and a high-risk apply task (like P1-38 and P1-51), the owner merges it, and this task is promoted with `depends_on` extended to that task.
2. A renderer-local cue callback passed through `CanvasRendererDeps` from `play/scene.ts`, with no contract change. It bends ADR-003 (the game layer would know a renderer detail) and needs a note in the ADR.

If `ops/decisions.md` has no entry that picks one and the chosen route is not applied, stop at L0 and say so.

## Goal

Each layer of the route lights with one note: the rising ladder for a normal route, the falling muffled ladder for a dead end, spaced at least 70 ms apart, panned across the screen as in v8.

## Read first

- `ops/decisions.md` (D-042, and the Q3 entry once written), `ops/reviews/contract-change-1.md` and `contract-change-3.md` (the format and the migration notes)
- `app/packages/renderers/canvas/src/renderer.ts` (`runBatch`: the route phase lights `tun.litDepth` layer by layer, and the backward phase runs one wave per layer)
- `app/web/src/audio/` (the `neuron` cue), `app/web/src/play/director.ts` and `audio-cues.ts` (from P1-58)
- `docs/demo/hebbel-v8-fly-through.html` (where `sfx("neuron", ...)` is called per path node)

## Allowed files

- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts`, `conformance.test.ts`
- `app/web/src/play/director.ts`, `director.test.ts`, `audio-cues.ts` and its test, `scene.ts`
- (route 1 only, after the apply task has merged: nothing in `app/packages/contracts`; the hook already exists there)

## Acceptance criteria

- The renderer calls the layer hook once per lit layer, in order, from the route phase (and nowhere else), with the layer index and the count, also under reduced motion (one call per layer, close together) and in fast mode. It is never called when the batch is cancelled, and a hook that throws does not stop the batch.
- The director turns each call into a `neuron` cue with the layer index as the ladder step, the tier, and a pan from the index. For a hallucination the dead-end ladder is used and stops at the dead layer.
- A test with a fake renderer and a fake audio shows the order whoosh, notes, boing, chord. A renderer test shows the hook order `onRouteLaid` after the last layer hook.
- With sound off or no audio, no behaviour changes and no error.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/play`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): play a batch with Sound on. The notes must climb with the layers as they light, and the dead end must step down.

## Out of scope

- Any other sound, or the contract change itself (its own task).
