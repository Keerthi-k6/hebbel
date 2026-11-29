---
id: P1-83
title: Follow the signal (chase camera) becomes the default fly-through, First person stays optional
phase: 1
workstream: renderer
model: opus
risk: medium
autonomy: L1
depends_on: [P1-73]
turn_budget: 110
---

Agent: `builder-renderer`. Schedule: tonight, wave 2 (after P1-73, which edits the same renderer files). From decision D-068 (owner direction: the default animation is Follow the signal, ported from `docs/demo/hebbel-terminal.html`; First person stays as an optional setting). Model note: this is the visual centrepiece and touches the renderer's camera, route and tube drawing; sonnet is enough only if the builder keeps to the port described here.

Today the real renderer already has a chase camera, but only as a dev option (`createCanvasRenderer({ camera: "chase" })`, `setCamera`), and `batch.test.ts` asserts that First person is the default and that chase stays off the `SceneRenderer` interface. This task makes chase the default, ports the terminal page's chase pieces, keeps the First person pieces together and untouched, and gives the player a way to pick.

## Goal

A new player sees the signal followed by a chase camera on every batch, the route and tube drawn as in `hebbel-terminal.html`. First person is one setting away and works as before. The event order, the scoring, Skip animation, Reduce effects and the Canvas fallback are unchanged.

## Read first

- `ops/decisions.md` (D-068, D-065 item 1), `docs/design/v9-spec.md` (section 6, tunnel timing stays as built)
- `docs/demo/hebbel-terminal.html`: `planBatch`, `buildRoute`, `routeAt`, `flightPose`, `updateCamera`, `drawTube`, `drawHead`, `drawStreaks`, the `FX` table, the `fly.cam === "chase"` branches (lines about 1157 to 1230, 1478 to 1600, 1930), and the `camSel` select with its storage key. For contrast read `buildWall`, `setupWarp`, `renderGL`, `drawWarpOverlay`: these stay together for First person.
- `app/packages/renderers/canvas/src/renderer.ts` (`CameraMode`, `setCamera`, `getTunnelInfo`, line 371 default), `timeline.ts`, `tiers.ts`, `tunnel-look.ts`, `tunnel/` (every file), `batch.test.ts` (the "playBatch: cameras" block, the event-order tests)
- `app/packages/contracts/src/renderer.ts` (`BatchHooks`: the order of `onLayerLit`, `onRouteLaid`, `onSignalArrived`, `onBackwardDone`; read only)
- `app/web/src/play/scene.ts`, `scene.test.ts`, `app/web/src/components/Controls.tsx`, `components.test.tsx` (the drawer tests)

## Allowed files

- `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts`
- `app/packages/renderers/canvas/src/timeline.ts`, `app/packages/renderers/canvas/src/timeline.test.ts`
- `app/packages/renderers/canvas/src/tiers.ts`
- `app/packages/renderers/canvas/src/tunnel-look.ts`, `app/packages/renderers/canvas/src/tunnel-look.test.ts`
- `app/packages/renderers/canvas/src/tunnel/` (every file in it)
- `app/packages/renderers/canvas/src/batch.test.ts`, `app/packages/renderers/canvas/src/index.ts`
- new files: `app/packages/renderers/canvas/src/chase.ts`, `app/packages/renderers/canvas/src/chase.test.ts` (route and pose, pure)
- `app/web/src/play/scene.ts`, `app/web/src/play/scene.test.ts`
- new files: `app/web/src/play/camera-setting.ts`, `app/web/src/play/camera-setting.test.ts`
- `app/web/src/components/Controls.tsx`, `app/web/src/components/components.test.tsx` (the Controls tests only)

Do not use the banned five-letter word for the title-screen board anywhere in `app/packages/renderers/canvas/src/` (the `no-circuit.test.ts` scan).

## Acceptance criteria

- Default camera: `new CanvasRenderer(...)` and `createCanvasRenderer()` with no camera option report `getTunnelInfo().camera === "chase"`. The existing "defaults to first person" test is replaced by one that asserts chase, and a second asserts `"first-person"` still selectable through the constructor and `setCamera`. Failure path: `setCamera("sideways")` still throws a `RangeError`.
- Player setting: `camera-setting.ts` reads and writes one local-storage value under its own key (not the player-state contract, which stays untouched), with values `"chase"` and `"first-person"`. A missing, empty or unknown value reads as `"chase"`; a blocked storage never throws. `scene.ts` applies the stored value to the renderer before each batch and when the setting changes. The drawer in `Controls.tsx` shows "Camera" with the options "Follow the signal" (first) and "First person"; a component test asserts the labels, the default selection, and that choosing First person writes the value. Failure path: a test asserts a corrupt stored value selects Follow the signal.
- Chase port, deterministic: `chase.ts` holds the pure route and pose maths ported from the terminal page (`buildRoute` as a Catmull-Rom spline through the lit nodes with the arrival at the mascot, `routeAt`, `flightPose` for the chase branch including the 52 unit camera lag, the chase tube and head sizes). `chase.test.ts` pins, for a fixed seed and a fixed node list, the route length, 5 sampled route points, and the camera position and target at 5 values of `fly.s` (name the tolerance, estimate: 1e-6), and asserts the same inputs give the same outputs twice. Failure path: an empty or single-node path throws a clear error or returns the documented fallback, never NaN.
- FX tiers: the per-tier flight look used by the chase camera (duration, tube width, brightness, flare, shake, rails, sparks, streaks) comes from the terminal page's `FX` table; a table test pins each tier's values value for value. Frontier is visibly bigger than slop in every pinned number.
- First person intact: the First person code paths (`buildWall`, `setupWarp`, `renderGL` and `drawWarpOverlay` equivalents in `tunnel/`) are not changed in behaviour. The existing First person tests pass unchanged except the default-camera test above. A test plays a batch with `camera: "first-person"` and asserts the hook order and the tunnel info.
- Event order, both cameras: one parametrised test plays the same plan with chase and first person, in normal speed, fast mode, Reduce effects and a skipped animation, and asserts the hook calls are exactly `onLayerLit(0..steps-1)` strictly increasing, then `onRouteLaid`, then `onSignalArrived`, then `onBackwardDone`, once each, and that a throwing hook does not stop the batch. A cancelled batch makes no further calls.
- Scoring identical: the `BatchPlan` is never mutated (deep-equal before and after), and the visual state after `playBatch` (lit edges, weights shown) is equal across chase, first person and skip for the same plan. The renderer never reads or changes points.
- Sound order kept: the web director's cue tests (`app/web/src/play/audio-cues.test.ts`, `director.test.ts`) pass unchanged; the cues still hang off the same hooks.
- Canvas fallback: with no WebGL the chase camera runs on the 2D tunnel path; a test with the fake 2D surface plays a chase batch to the end. Skip animation still cuts to the end state; Reduce effects keeps the no-shake, no-flash behaviour (the existing assertions for `shake` stay green for chase).
- No regressions: the mascot size floor from P1-73 holds in the chase frames (the P1-73 drawn-size tests pass), no dark disc at arrival, the P1-56 distance rule holds. `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/play web/src/components`
- `cd app && npm run ci`
- Visual check for the corp session (not run by the queue): on the real game at 412 by 915 and 1440 by 900, play one batch with the default camera and compare with `docs/demo/hebbel-terminal.html` on the same tier: the camera trails the glowing signal head along the route, the tube brightens with tier, the pull-back shows the lit wires. Then choose First person in the drawer and confirm the old tunnel still plays.

## Out of scope

- The title screen (P1-74), the mascot sprites (P1-73), the contracts (the camera is not added to `PlayerStateV1`; a needed change goes through `ops/reviews/contract-change-<n>.md`), the game-core plan (`planBatch` there is already the source of the route; only port the page's version if a test shows the renderer needs it), scoring, Playwright, the settings copy beyond the one Camera row (P1-77).
