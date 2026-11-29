# ADR-003: One scene interface, several renderers

Status: accepted on 28 November 2026.

## Context

The owner wants to compare several animation approaches in the real game (plain canvas, a WebGL 2D renderer, a 3D renderer) and choose one, and expects many art iterations ("inside a computer", cooler weight travel, mascot growth). Game logic must not care which renderer runs.

## Decision

1. Game core owns the network: topology, the route planned for each answer (`BatchPlan`), training maths, loss and mascot stage. It is deterministic: the same seed and tier always give the same route, so every renderer shows the same thing.
2. Each renderer implements `SceneRenderer` (contract in `../contracts/renderer.ts`). It only draws what game core tells it, and reports progress through hooks (route laid, signal arrived, backward pass done).
3. Three variants, each its own package and its own lazy-loaded chunk, so a player downloads only the one in use:
   - `canvas`: a port of the v7 demo. Baseline and fallback. No dependencies.
   - `pixi`: WebGL 2D (PixiJS) with glow and particle effects.
   - `three`: 3D (three.js) with bloom.
4. Selection order: `?renderer=` in the URL, then the saved setting, then a default chosen by the owner after task P1-17. If WebGL fails to start, or frames stay slow, the app falls back to `canvas` at low quality and remembers it.
5. Every renderer honours `setSpeed` (fast mode and skip), `setQuality` (reduce effects) and `prefers-reduced-motion`.
6. The share snapshot comes from `snapshot()`, so each renderer decides how to export its picture.

## Alternatives considered

- Pick one library now: the owner asked to compare in the real game first.
- Put renderer logic inside the interface: makes art iterations risky and untestable.

## Consequences

- Art iterations are renderer-only changes and cannot break scoring or state.
- Three renderers cost build time. Task P1-17 measures them so the owner can drop the losers.

## Revision after D-030 to D-039 (proposed, pending the owner's confirmation of the pixi removal)

- `three` is discarded (D-030). The v8 prototype is the visual base (D-039).
- Proposed: one renderer, `canvas`. It is plain canvas 2D for the world, network and mascot, plus one raw WebGL fragment-shader pass for the warp tunnel. Why this is the simplest option: the scene is mostly one custom shader and 2D draws, so a scene-graph library adds a dependency without removing work; it adds no package to the lockfile; and the prototype's code ports almost directly. `pixi` is removed in P1-37 if the owner agrees.
- The fallback changes meaning. Degrading happens inside the renderer: no WebGL, a lost context, "Reduce effects" or slow frames switch the tunnel to its 2D version. The app no longer swaps to a second renderer, and `mount` rejects only when 2D canvas is unavailable. The contract text for this is in `ops/reviews/contract-change-1.md`.
- Selection order drops the `?renderer=` switch and the saved renderer setting for play. The dev lab page (P1-47) has its own knobs on the concrete renderer.
- The interface contract is unchanged: game core still owns the network and the plan, the renderer still draws it, and the three hooks still fire in the D-032b order.

## Verify

- Frame rate and memory per renderer on desktop and on a throttled phone profile (task P1-17).
- Chunk sizes per renderer.
