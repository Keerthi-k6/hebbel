---
id: P1-13
title: 3D renderer (three.js)
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L2
depends_on: [P1-02, P1-11, P1-12]
turn_budget: 90
---

## Goal

Build the `three` variant in `app/packages/renderers/three/`: the network in real 3D inside a computer case, with bloom, a gentle camera and drag to rotate.

## Read first

- `../contracts/renderer.ts`, `../adr/003-rendering-abstraction.md`, the canvas renderer (P1-11), three.js's current docs

## Allowed files

- `app/packages/renderers/three/**`
- `app/package-lock.json` (the new three entry only), exact version pin (D-016). The security review must approve the new package

## Acceptance criteria

- Passes the renderer conformance kit; same route as canvas for the same plan.
- Lazy-loadable as its own chunk; clean `mount` failure without WebGL.
- Bloom on high quality only; low quality turns post-processing off.
- Pixel mascot stays crisp (sprite with nearest-neighbour filtering).
- Respects speed, quality, reduced motion; `snapshot()` returns a PNG.
- Dependencies: three.js (exact version) and its official post-processing modules only; the security reviewer approves.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): screenshots at 390 by 844 and at 1440 by 900 attached to the review, and a real-browser check through the dev gallery (D-009, D-019).

## Out of scope

- Final art.
