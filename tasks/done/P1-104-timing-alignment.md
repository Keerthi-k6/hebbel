---
id: P1-104
title: Timing alignment: pull start, trace offset, note count, whoosh, bloops, flight sparks
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-102]
turn_budget: 60
---

From decision D-088 (Q3) and `ops/reviews/arrival-compare.md` items 11, 12, 14, 15, 19 and 20. The reverse pulse and the connect-back sounds are in (P1-102); this task aligns the remaining timings and counts with the reference.

## Goal

The pull, the trace, the forward notes, the whoosh and the thinking bloops match the reference page's timing and counts.

## Read first

- `ops/reviews/arrival-compare.md` (items 11, 12, 14, 15, 19, 20, with the T: line references; section 4 step 4)
- `docs/demo/hebbel-terminal.html` (T:2503-2516, T:2533-2535, T:2335, T:1873, T:1826-1836, T:2483)
- `app/packages/renderers/canvas/src/renderer.ts` (the pull start at R:1132-1150, TRACE_START_FRACTION at R:1156, the flight), `renderer.test.ts`
- `app/packages/renderers/canvas/src/trace.ts` (the schedule), `trace.test.ts`
- `app/web/src/play/director.ts`, `director.test.ts`, `app/web/src/play/audio-cues.ts`, `audio-cues.test.ts`

## Allowed files

- `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts`
- `app/packages/renderers/canvas/src/trace.ts`, `app/packages/renderers/canvas/src/trace.test.ts`
- `app/packages/renderers/canvas/src/tunnel/chase-scene.ts`, `app/packages/renderers/canvas/src/tunnel/chase-scene.test.ts` (the per-neuron flight effects only)
- `app/web/src/play/director.ts`, `app/web/src/play/director.test.ts`
- `app/web/src/play/audio-cues.ts`, `app/web/src/play/audio-cues.test.ts`

## Acceptance criteria

- Pull start (item 14): the pull starts 900 ms after arrival (1000 for a dead end), with the flash simultaneous, not flare-then-hold; the named constants replace the 320+900 sequence.
- Trace start offset (item 15): the trace starts at the reference's blend threshold (about 1086 ms after the pull start), replacing TRACE_START_FRACTION 0.5's 1050; the about-285 ms lateness is gone.
- Forward note count (item 11): a success plays notes 0..5 (the top two ladder steps, 880 and 1046.5 Hz, included) and a dead end 0..2, matching the reference's i=0 before layer 1 then i=L per layer; the pan is 0 for the first note then alternates +.3/-.3 (not a sweep).
- Whoosh (item 19): starts after the 260 ms hold (not at onRouteLaid), duration fly.dur*factor() with the route-length clamp (not the fixed per-tier table); fast mode uses factor .35 (not /2).
- Thinking bloops (item 20): a think blip every 420 ms during route lighting (not one voice at judging).
- Per-neuron flight effects (item 12): the reference's onPass sparks, kick and flare per neuron during the flight.
- Tests: each item gets a timing/count test against the reference numbers (the trace schedule tests extend; the director order tests update), with at least one failure path per item. Scoring, hooks and the end state are unchanged.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers web/src/play`
- `cd app && npm run ci`

## Out of scope

- The camera pull-back blend (P1-103), the dead-end chroma split (needs the shader), the default sound style (kalimba stays per D-088), reduced-motion behaviour beyond what the timings touch.
