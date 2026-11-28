---
id: P1-11
title: Canvas renderer and the renderer conformance test
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L2
depends_on: [P1-01]
turn_budget: 90
---

## Goal

Port the v7 scene to `app/packages/renderers/canvas/` behind the `SceneRenderer` interface, and write the shared conformance test every renderer must pass.

## Read first

- `../contracts/renderer.ts`, `../adr/003-rendering-abstraction.md`, `../../10-locked-theme.md` (the after-each-answer sequence and "open for iteration")
- `docs/demo/hebbel-v7-network.html` (all drawing code)

## Allowed files

- `app/packages/renderers/canvas/**`
- `app/packages/renderers/conformance/**` (new shared test kit)

## Acceptance criteria

- Implements every `SceneRenderer` method. `playBatch` draws the route first, then the signal, then the backward pass, calling the hooks in that order; never both route and signal at once.
- Draws what it is given: topology, weights, neuron levels and tints, dead neurons, inputs, mascot stage and mood (awake, meh, sad, sleep, happy), evolution.
- Portrait grows top to bottom, landscape left to right. Device pixel ratio capped at 2.
- `setSpeed`, `setQuality`, reduced motion and `snapshot()` work.
- First art pass toward "inside a computer": the starfield is replaced by a circuit-board background (traces, chip outline), kept subtle. This is a starting point for iteration, not final art.
- Conformance kit: given a fake host, checks method presence, hook order, speed scaling and that `dispose` releases the animation loop.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): a screenshot at 390 by 844 and at 1440 by 900 attached to the review, and a real-browser check (D-009).

## Out of scope

- WebGL variants (P1-12, P1-13).
