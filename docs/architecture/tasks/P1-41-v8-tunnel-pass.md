---
id: P1-41
title: v8 warp tunnel pass (WebGL shader with a 2D fallback)
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-40]
turn_budget: 90
---

Agent: `builder-renderer`. From D-034, D-037, D-038 and D-039. Runs after P1-40 and before P1-42, and alone in the canvas package.

## Goal

A self-contained tunnel module inside the canvas package: the polar warp-speed tunnel as a WebGL fragment shader, plus a plain 2D version with the same interface. It draws one frame from parameters and knows nothing about game logic, plans or hooks. P1-42 drives it.

## Read first

- `ops/decisions.md` (D-034, D-037, D-038, D-039)
- `docs/demo/hebbel-v8-fly-through.html` (`initGL`, `setupWarp`, `renderGL`, `drawWarpOverlay`, `useWarp`, the `FX` table and the `trap` easing)
- `docs/architecture/contracts/renderer.ts` (to see what the module must not depend on)
- `app/packages/renderers/canvas/src/` (as left by P1-40)

## Allowed files

- `app/packages/renderers/canvas/src/tunnel/**` (new)
- `app/packages/renderers/canvas/src/index.ts` (export only if needed)

## Acceptance criteria

- One interface, two implementations: `createTunnel(canvas, options)` returns a tunnel with `setLook(params)`, `draw(state)`, `resize(width, height, dpr)`, `kind` (`"webgl"` or `"2d"`) and `dispose()`. `state` carries route progress, tier look (stretch, contrast, brightness, flare, shake, streak count), the lit-layer depth, and whether the route ends in a dead neuron. No plan, no hook, no game types.
- WebGL pass: a fragment shader with polar wedges, radial speed streaks (longer toward the edge, nothing at the centre), a 1/r depth mapping, a glowing vanishing point and a small traveller at the centre that grows as it is approached (D-034). Walls and route nodes use the deep-space palette, not a circuit board (D-035).
- Quality on a phone (D-037, D-038): anti-aliased wedge edges, a shader resolution scale between 0.5 and 1 that drops when frames are slow and recovers slowly, no per-frame allocation, and drawing driven by the real time passed so a slow frame never makes motion jump.
- Fallback: no WebGL, a failed shader compile, a lost context (the tunnel switches to 2D in the middle of a flight without throwing and without a blank frame), `setQuality("low")` and reduced motion all use the 2D implementation. A shader or context failure is reported once through an optional callback, never as an exception.
- Speed easing is a pure function with tests: accelerate, hold, ease out for a normal route, and a longer ease-out that stalls at the dead end for a hallucination.
- Tests (jsdom and a fake GL context, since no browser runs in the container): implementation choice for each failure mode, the context-loss switch, resolution-scale control, the easing maths, disposal releases the context and listeners. At least one failure path per behaviour.
- A dev-only debug getter returns frame-time percentiles (p50, p95, p99) over the last 300 frames, so the owner can read pacing on a phone (D-038).

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): the tunnel in a real browser at 390 by 844 with touch emulation, with and without WebGL (disable it in the browser flags), and the frame-time percentiles noted (D-009).

## Out of scope

- The order of events in one answer, hooks and cameras (P1-42).
- Further tunnel motion polish. D-039 says it waits until v1 runs locally.
