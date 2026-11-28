---
id: P1-21
title: Renderer gallery (dev only)
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-11]
turn_budget: 60
---

A temporary page for looking at the renderers in a real browser, before the game exists. Added by decision D-009 because the canvas renderer has only run against fakes. It is dev tooling: it must not ship, and it is deleted before launch.

## Goal

Show every built renderer variant on one page, driven by fixed fake data through the `SceneRenderer` interface, so the owner and the assistant can judge the look, the animation order and the phone and desktop layouts in a real browser.

## Read first

- `docs/architecture/adr/003-rendering-abstraction.md`, `docs/architecture/contracts/renderer.ts`
- `app/packages/renderers/canvas/` (the renderer and its conformance fixtures)
- `docs/demo/hebbel-v7-network.html` (the scene the canvas renderer ports)

## Allowed files

- `app/web/src/pages/dev/renderers.astro` (new)
- `app/web/src/components/dev/**` (new)
- `app/web/package.json` and `app/package-lock.json` (workspace dependencies on the renderer packages only)

## Acceptance criteria

- The page is at `/dev/renderers`. It lists the renderer variants (`canvas`, `pixi`, `three`). A variant that is not built yet shows "not built yet" and does not break the page.
- Each built variant mounts through `SceneRenderer` with fixed fake network and plan data, in a box that is 390 wide on a narrow screen and fills the width on a wide one.
- Controls: a play button that runs one batch (route first, then signal, then the backward pass, in that order, never both at once), a reset button, and a switch for reduced motion. A readout shows each hook call in order and the frame rate.
- Variants load by dynamic import, one at a time, so the page ships no renderer the visitor did not pick.
- The page is development only. `npm run build` in `app/web` must not put `/dev/renderers` or its component code in `dist/`. A test or a build check proves it.
- Text on the page follows the copy style. No answers or real content appear.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any change to a renderer package, the game, the API or the contracts.
- Screenshots. The assistant takes them in the Mac session after this merges.
