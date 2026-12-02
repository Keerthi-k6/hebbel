---
id: P1-37
title: Remove the pixi renderer and its circuit-board look
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L2
depends_on: [P1-36]
turn_budget: 50
---

Agent: `builder-renderer`. From D-030 and D-035. Gate: the planner recommends this removal, but the owner confirms it first (open question in the planning message). Do not start until the owner has said yes. If the owner says no, this task is dropped, the circuit-board look in pixi is replaced by a deep-space look in a new task, and contract-change-1 keeps `"pixi"` in the id union. Lockfile order: run it alone.

Why remove it: the v8 design is a canvas 2D scene plus one raw WebGL fragment-shader pass for the tunnel. Pixi would add a large dependency (its size is not measured here) to wrap a scene that is mostly one custom shader and a few thousand 2D draws, and the owner has said pixi is "the same as plain HTML and CSS" for this purpose (D-030). The circuit-board backdrop and glow filters in pixi are exactly the look D-035 reverses, so keeping pixi means rebuilding it too.

## Goal

Delete the `pixi` renderer package and its wiring, so the repository has exactly one renderer package (`canvas`) plus the conformance kit.

## Read first

- `ops/decisions.md` (D-030, D-035, D-039)
- `docs/architecture/adr/003-rendering-abstraction.md`
- `app/packages/renderers/pixi/package.json`

## Allowed files

- `app/packages/renderers/pixi/**` (delete the whole package)
- `app/packages/renderers/conformance/src/checks.ts`
- `app/packages/renderers/conformance/src/checks.test.ts`
- `app/web/package.json` (remove `@hebbel/renderer-pixi` only)
- `app/web/src/components/dev/variants.ts`
- `app/web/src/components/dev/variants.test.ts`
- `app/tsconfig.json` (remove the `pixi` reference only)
- `app/package-lock.json` (remove `pixi.js`, `@hebbel/renderer-pixi` and anything only they needed; no other package may change version)
- `docs/architecture/00-overview.md`
- `docs/architecture/01-dependency-graph.md`
- `docs/11-build-phases.md` (variant B becomes "dropped in favour of plain canvas, see ADR-003")

## Acceptance criteria

- `app/packages/renderers/pixi/` no longer exists. `app/packages/renderers/` holds `canvas` and `conformance` only.
- No import of `pixi.js` or `@hebbel/renderer-pixi` remains under `app/`. `npm ls pixi.js` reports nothing.
- The conformance kit accepts `"canvas"` only and rejects anything else, with a test for the rejection.
- The dev gallery lists canvas only. `variants.test.ts` is updated to match.
- `npm audit --omit=dev` is no worse than before, and `npm run audit:licences` reports no new finding.
- The docs describe the renderer set as one plain canvas renderer with an internal WebGL tunnel pass. No doc claims a second renderer variant exists.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): open `/dev/renderers` and confirm it still loads with canvas only.

## Out of scope

- Editing the frozen contract (P1-38).
- Replacing the circuit-board backdrop in the canvas renderer (P1-40 does that).
