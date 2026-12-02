---
id: P1-103
title: Camera pull-back blend (needs a design decision)
phase: 1
workstream: renderer
model: opus
risk: medium
autonomy: L0
depends_on: [P1-102]
turn_budget: 60
---

Agent: `builder-renderer`, after the owner picks an option. **This task needs a design decision and starts at L0 (propose only).** Nothing else depends on it, and it does not block P1-99 to P1-102. Step 5 of the arrival port (D-086, `ops/reviews/arrival-compare.md` difference 13 and section 4 step 6). It stays last because P1-100 and P1-102 also edit `renderer.ts`.

## The decision

Answered: option 2, recorded by the owner in `ops/decisions.md` as D-088 (Q2) — pull back inside the tunnel scene, then cross-fade late; option 3 only if a jump is still visible at the hand-off.

The reference pulls the camera back: `S.blend` 1 to 0 over 2100 ms (1500 reduced) with `easeIO`; the camera position lerps linearly in the blend, the target and up by `easeSine(blend)`, the field of view and `oy` linearly, and the fog near and far lerp (T:1220-1233, T:2329-2332). The real game has two canvases: the tunnel (chase scene) and the overview. At pull-out it cross-fades the tunnel canvas opacity from 1 to 0 over a static overview (`PULL_MS` 2100, `easeInOut`). There is no camera move.

Options:

1. Keep the cross-fade. No work, and the visible gap stays. Choose this if P1-100 and P1-102 already read as the reference at the corp check.
2. Pull back inside the tunnel scene, then cross-fade late. The chase painter moves its own camera along the reference blend (position, target, up, fov, fog) for the first part of the 2100 ms, and the tunnel opacity falls over the last third while the overview is already at its rest framing. No hand-off needs the two views to agree exactly, only to look alike where they overlap. Renderer only, small, no contract change.
3. Scripted overview zoom matched to the chase pose. Drive both canvases from one renderer-owned blend: the tunnel camera pulls back (as in 2) and the overview scales and translates from the mascot point (zoomed in) to its rest framing, so at the hand-off the apparent size and position of the mascot match. The most faithful look without a shared scene, and the most work: the hand-off pose has to be computed per layout and per orientation.
4. One shared camera and scene (draw the overview through the chase projection). The reference's actual behaviour, but it rewrites the overview renderer and is out of proportion for this port.

**Planner recommendation: option 2 first, then option 3 only if the corp check still shows a jump at the hand-off.** Reasons: option 2 needs no change to the overview, keeps the two canvases independent (ADR-003), and removes the "nothing moves" gap, which is the largest visible one. Option 3 can be added on top later without undoing option 2. Option 4 is not recommended.

## Goal

After the owner chooses an option: the pull-out moves the camera as the reference does, to the extent the option allows, with the same 2100 ms (1500 reduced) duration and `easeInOut`.

## Read first

- `ops/reviews/arrival-compare.md` (difference 13, section 4 step 6)
- `docs/demo/hebbel-terminal.html` (T:1199-1233 the chase and overview camera pose, T:2329-2335 `revealConnection` blend)
- `app/packages/renderers/canvas/src/renderer.ts` (`runBatch` step 4a, `tunnelOpacity`, `showTunnel`)
- `app/packages/renderers/canvas/src/chase.ts` (`chasePose` and its constants), `tunnel/chase-scene.ts`, `tunnel/types.ts`, `layout.ts`
- `docs/architecture/adr/003-rendering-abstraction.md`

## Allowed files

At L0 only this task file is edited, with the owner's answer. After the answer, for option 2:

- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts`, `batch.test.ts`
- `app/packages/renderers/canvas/src/chase.ts`, `chase.test.ts`
- `app/packages/renderers/canvas/src/tunnel/chase-scene.ts`, `types.ts`, `canvas-tunnel.ts`, `canvas-tunnel.test.ts`, `gl-tunnel.ts`, `fakes.ts`
- `app/packages/renderers/canvas/src/tunnel/easing.ts`, `easing.test.ts`

Option 3 adds `app/packages/renderers/canvas/src/layout.ts` and `layout.test.ts`; the planner updates this list before the builder starts. No change in `app/packages/contracts`, `app/web`, scoring, game-core or the API. No new package.

## Acceptance criteria

- The owner has recorded the chosen option in `ops/decisions.md` (the planner or the session writes the entry), and this file names it. Without that, the builder stops at L0.
- Option 2: the chase camera at pull-out follows the reference blend, with the same duration (2100 ms, 1500 reduced), `easeInOut`, linear position, `easeSine` for target and up, linear fov and fog, from the arrival pose to the overview framing; the tunnel opacity is 1 until the blend passes two thirds of the pull and falls to 0 by its end; the overview rest framing and the tunnel-hidden end state are unchanged.
- Reduced motion keeps the 1500 ms calm version; reduce effects shows no camera move beyond the opacity fade.
- Unchanged: the order and timing of the hooks, the trace and its sounds from P1-102, the end state, scoring and the published state.

## Checks

- Deterministic tests with `ManualClock`: the camera pose at 0, 25, 50, 75 and 100 percent of the pull equals the reference formula's values within 0.001 (computed in the test from T:1220-1233); the tunnel opacity at those points matches the option's rule; at 100 percent the tunnel is hidden and the overview untouched; a cancelled batch leaves no half-pulled camera (failure path).
- `cd app && npm run test -- renderers`
- `cd app && npm run ci`
- Corp session visual check (not run by the queue): play the same answer on `docs/demo/hebbel-terminal.html` and on the real game side by side and compare the pull-back from the arrival pose to the overview: the move, its easing, the hand-off with no jump, and the wires staying lit. Record the result as the next entry in `ops/decisions.md`.

## Out of scope

- The reverse pulse and its sounds (P1-102), the arrival effects (P1-100), the pull start and trace start offsets (report items 14 and 15).
- Option 4, and any change to the contracts.
