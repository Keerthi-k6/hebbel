---
id: P1-38
title: Apply contract change 1 (renderer id, mascot moods, settings)
phase: 1
workstream: core
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-36, P1-37]
turn_budget: 50
---

Agent: `builder-core`. Gate: do not start until `ops/reviews/contract-change-1.md` says "approved" in its decision line. The owner merges this task (high risk, frozen contracts). If the owner keeps pixi, edit the id union to `"canvas" | "pixi"` as that file says.

## Goal

Make the frozen contracts match `ops/reviews/contract-change-1.md`, and nothing more.

## Read first

- `ops/reviews/contract-change-1.md` (the whole file; it is the spec)
- `docs/architecture/contracts/README.md`
- `app/packages/contracts/src/renderer.ts`, `app/packages/contracts/src/player-state.ts`
- `docs/architecture/adr/008-player-state.md`

## Allowed files

- `docs/architecture/contracts/renderer.ts`
- `docs/architecture/contracts/player-state.ts`
- `docs/architecture/contracts/README.md` (add one line to the change log; no other edit)
- `app/packages/contracts/src/renderer.ts`
- `app/packages/contracts/src/renderer.test.ts`
- `app/packages/contracts/src/player-state.ts`
- `app/packages/contracts/src/player-state.test.ts`
- `app/packages/contracts/src/json-schema.ts` and `app/packages/contracts/src/json-schema.test.ts` (only if an exported JSON Schema changes)
- `app/packages/renderers/conformance/src/checks.ts`
- `app/packages/renderers/conformance/src/checks.test.ts`

## Acceptance criteria

- `SceneRenderer.id` is `"canvas"` (or the owner's variant of it) in both the doc draft and the runtime type.
- `MascotMood` is `"awake" | "meh" | "sad" | "sleep" | "happy" | "listen" | "think" | "smug" | "dizzy" | "dim"` in both places, with a comment for each new value.
- The comment on `mount` says the renderer degrades to its own 2D tunnel without WebGL and rejects only when 2D canvas is unavailable.
- `settings.renderer` accepts `"auto" | "canvas"`. A stored `"pixi"` or `"three"` reads as `"auto"`. Test: a state with `renderer: "three"` loads with no corrupt notice and no backup slot written, and saving it writes `"auto"`. Failure-path test: `renderer: "gl"` is still rejected.
- The stored `version` is still 1, and a state written before this change still validates (a fixture proves it).
- The conformance kit checks the single id and accepts every new mood in `setMascot`.
- The change log in `docs/architecture/contracts/README.md` has one new line naming this change and `ops/reviews/contract-change-1.md`.
- No other contract file changes. No hook, option or method is added to `SceneRenderer`.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any renderer drawing code (P1-40 to P1-42) and any UI change (P1-45).
- Skipped prompts in player state (contract-change-2, P1-39).
