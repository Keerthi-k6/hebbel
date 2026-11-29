---
id: P1-36
title: Remove the three.js renderer
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L2
depends_on: []
turn_budget: 50
---

Agent: `builder-renderer`. From D-030 (three.js is discarded). Lockfile order: this task changes `app/package-lock.json`, so run it alone, with no other lockfile task in progress. It goes before P1-37.

## Goal

Delete the `three` renderer package, its wiring and its dependencies (`three` and `@types/three`), and the documentation mentions that describe it as a planned variant.

## Read first

- `ops/decisions.md` (D-030, D-039)
- `docs/architecture/adr/003-rendering-abstraction.md` (the planner has already added a revision note)
- `app/packages/renderers/three/package.json`
- `app/web/src/components/dev/variants.ts`

## Allowed files

- `app/packages/renderers/three/**` (delete the whole package)
- `app/packages/renderers/conformance/src/checks.ts`
- `app/packages/renderers/conformance/src/checks.test.ts`
- `app/web/package.json` (remove `@hebbel/renderer-three` only)
- `app/web/src/components/dev/variants.ts`
- `app/web/src/components/dev/variants.test.ts`
- `app/tsconfig.json` (remove the `three` reference only)
- `app/package-lock.json` (remove the `three`, `@types/three` and `@hebbel/renderer-three` entries and anything only they needed; no other package may change version)
- `docs/architecture/00-overview.md`
- `docs/architecture/01-dependency-graph.md`
- `docs/11-build-phases.md` (variant C in Phase 1 scope becomes "discarded in D-030")

## Acceptance criteria

- `app/packages/renderers/three/` no longer exists.
- No import of `three`, `@types/three` or `@hebbel/renderer-three` remains anywhere under `app/`. `npm ls three` reports nothing.
- The conformance kit accepts `"canvas"` and `"pixi"` as renderer ids and rejects anything else, with a test for the rejection (the id union in the frozen contract still lists `"three"` until P1-38; do not touch the contract).
- The dev gallery lists canvas and pixi only. `variants.test.ts` is updated to match.
- `app/package-lock.json` has no `three` entries, and `npm audit --omit=dev` is no worse than before.
- The docs no longer describe three.js as a variant to build. Past task files in `tasks/done/` and `docs/architecture/tasks/P1-13-three-renderer.md` stay as the record.
- Nothing else changes. The files `CLAUDE.md` (folder map) and `.claude/agents/builder-renderer.md` also mention three, but they are the owner's: list them in the final message.

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): open `/dev/renderers` and confirm it still loads and lists canvas and pixi.

## Out of scope

- Removing pixi (P1-37) and editing the frozen contract (P1-38).
- Any new renderer work.
