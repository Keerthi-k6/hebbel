---
id: P1-47
title: One dev lab page replacing the gallery and the interface preview
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-42, P1-43, P1-45]
turn_budget: 80
---

Agent: `builder-ui`. From D-030 (one page like the v7 demo, not two dev pages) and D-039.

## Goal

One dev-only page, `/dev/lab`, in the style of the v7 and v8 demos: the real full-bleed scene with the real floating interface, driven by fixtures instead of the API, with a controls drawer to try every tier, the dead end, both cameras, every world stage and every mascot expression. It replaces `/dev/renderers` and `/dev/ui`, which were review tools built before the game was wired.

## Read first

- `ops/decisions.md` (D-017, D-030, D-039)
- `docs/demo/hebbel-v8-fly-through.html` (the controls drawer, the card gallery and the share box, as a layout reference)
- `app/web/src/components/` (as restyled by P1-45), `app/packages/renderers/canvas/src/index.ts`, `app/packages/game-core/src/network/plan.ts`
- `app/web/src/components/dev/build.test.ts` and `page.test.ts` (the D-017 production-build test pattern to keep)

## Allowed files

- `app/web/src/pages/dev/lab.astro` (new)
- `app/web/src/lab/**` (new)
- `app/web/src/pages/dev/renderers.astro` (delete)
- `app/web/src/pages/dev/ui.astro` (delete)
- `app/web/src/components/dev/**` (delete the whole folder)

## Acceptance criteria

- `/dev/lab` is an Astro React island (`client:only="react"`) with the scene filling the screen and the interface floating over it, as in the real game.
- The controls drawer holds: forced tier (or "scripted"), dead end, camera (first person or chase), world stage (follows model size or forced 0 to 4), mascot expression picker, fast mode, skip, reduce effects, a frame-rate readout with p50, p95 and p99 from the renderer's debug getter, and a "Play batch" button. The renderer's hooks are shown as a live readout in the order they fire.
- A card gallery shows all seven card types and a share card preview below the first screen, on the same deep-space backdrop.
- Batches come from game core's `planBatch` with fixed seeds, and the network state from game core. No API call, no answer text, no randomness that differs between loads.
- Usable at 390 wide with touch (44 pixel targets, no horizontal scroll, page scroll works over the scene) and at 1440 wide.
- The old pages `/dev/renderers` and `/dev/ui` and the folder `components/dev/` are deleted, along with their tests, and a test asserts the routes no longer exist.
- Production build (D-017, amended by D-049): the lab page, its fixtures and its UI code are absent from the production bundle, with a build test that says so (same pattern as the old `build.test.ts`). The three small renderer methods `devShowExpressions`, `getTunnelDebug` and `setCamera` may appear in the shipped renderer, because they are inert without the lab.
- The page exposes one small test handle for Playwright (`window.__hebbelLab`: play a batch, read the hook log, read the tunnel kind) only in dev.
- Text follows the copy style. In dev, the console has no error other than a missing favicon.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): open `/dev/lab` on a phone and on a laptop and try every control.

## Out of scope

- The real game page (P1-14), Playwright setup (P1-48) and any change to the renderer or the components other than a bug the page exposes (note it in the final message).
