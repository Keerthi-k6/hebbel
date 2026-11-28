---
id: P1-12
title: WebGL 2D renderer (PixiJS)
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L2
depends_on: [P1-02, P1-11]
turn_budget: 90
---

## Goal

Build the `pixi` variant in `app/packages/renderers/pixi/`, aiming for a richer look than canvas: glow, particles, smoother signal trails, and the "inside a computer" setting.

## Read first

- `../contracts/renderer.ts`, `../adr/003-rendering-abstraction.md`, the canvas renderer (P1-11) as the behavioural reference, PixiJS's current docs

## Allowed files

- `app/packages/renderers/pixi/**`
- `app/package-lock.json` (the new pixi and filter entries only), exact version pins (D-016). The security review must approve each new package

## Acceptance criteria

- Passes the renderer conformance kit.
- Same plan produces the same route as canvas.
- Lazy-loadable as its own chunk. Fails `mount` cleanly when WebGL is unavailable so the app falls back.
- Respects speed, quality, reduced motion; `snapshot()` returns a PNG.
- One dependency (PixiJS, exact version) plus any official filter package used for glow; the security reviewer approves both.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): screenshots at 390 by 844 and at 1440 by 900 attached to the review, and a real-browser check through the dev gallery (D-009, D-019).

## Out of scope

- Final art. This is a comparison variant.
