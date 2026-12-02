---
id: P1-59
title: One sound per neuron connection, in step with the renderer
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-58, P1-61]
turn_budget: 60
---

Agent: `builder-ui`. From D-042 and D-048 (Q3): per-neuron notes use contract change 4, the additive optional `onLayerLit` hook, applied by P1-61 (high risk, the owner merges it). This task starts only after P1-61 and P1-58 are in `done`.

## Goal

Each layer of the route lights with one note: the rising ladder for a normal route, the falling muffled ladder for a dead end, spaced at least 70 ms apart and panned across the screen as in v8.

## Read first

- `ops/reviews/contract-change-4.md` (the hook semantics are the spec) and `app/packages/contracts/src/renderer.ts` (`BatchHooks.onLayerLit`, from P1-61)
- `app/packages/renderers/canvas/src/renderer.ts` (`runBatch`: the route phase lights `tun.litDepth` layer by layer, one tween per entry of `layerOrder`; under reduced motion or a single layer it is one tween)
- `app/packages/renderers/conformance/src/checks.ts` (the hook-order checks)
- `app/web/src/audio/` (the `neuron` cue), `app/web/src/play/director.ts` and `audio-cues.ts` (from P1-58)
- `docs/demo/hebbel-v8-fly-through.html` (where `sfx("neuron", ...)` is called per path node)

## Allowed files

- `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts`, `app/packages/renderers/canvas/src/batch.test.ts`, `app/packages/renderers/canvas/src/conformance.test.ts`
- `app/packages/renderers/conformance/src/checks.ts`, `app/packages/renderers/conformance/src/checks.test.ts` (one optional check)
- `app/web/src/play/director.ts`, `app/web/src/play/director.test.ts`, `app/web/src/play/audio-cues.ts` and its test `app/web/src/play/audio-cues.test.ts`

No change in `app/packages/contracts`: the hook already exists there.

## Acceptance criteria

- The renderer calls `onLayerLit(step, steps)` once per lit segment, in order, at the moment that segment starts to light, all before `onRouteLaid`, with `steps` equal to the number of distinct layers in `plan.activeEdges` (fewer for a dead end). It does so under reduced motion (the calls come together at the start of the single move), in fast mode and with no tunnel. It is never called after a cancelled batch, and a hook that throws does not stop the batch (the renderer catches the error; the three older hooks are guarded the same way).
- The director turns each call into a `neuron` cue: the step is the ladder step, the tier comes from the plan, the pan from `step / steps`. For a hallucination the dead-end ladder is used and stops at the dead layer. A consumer never assumes any spacing between calls, so the audio queue's 70 ms spacing does the work.
- Tests: a renderer test shows `onLayerLit` is called `steps` times in order and before `onRouteLaid` for a normal batch, a dead end, reduced motion and fast mode; a cancelled batch makes no further calls; a throwing hook does not stop the batch (failure path). A director test with a fake renderer and a fake audio shows the order whoosh, notes, boing, chord, and the dead-end ladder. A renderer that never calls the hook leaves the game playing, in silence for the per-neuron notes.
- The conformance package gets one optional check of the order and counts, skipped for a renderer that does not implement the hook.
- With sound off or no audio, no behaviour changes and no error.

## Checks

- `cd app && npm run test -- renderers web/src/play`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): play a batch with Sound on. The notes must climb with the layers as they light, and the dead end must step down.

## Out of scope

- Any other sound, and the contract change itself (P1-61).
