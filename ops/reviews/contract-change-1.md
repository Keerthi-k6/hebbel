# Contract change 1: renderer and player-state settings for the v8 design

- proposed by: the planner, at the owner's request (D-030, D-032b, D-035, D-039)
- date: written with the v8 task set (P1-35 to P1-49); see `ops/decisions.md` for dates
- contracts touched: `renderer` (`docs/architecture/contracts/renderer.ts`, `app/packages/contracts/src/renderer.ts`) and `player-state` (`docs/architecture/contracts/player-state.ts`, `app/packages/contracts/src/player-state.ts`)
- decision: **approved** by the owner on 2026-11-30 (relayed by the assistant, D-040). The earlier wording follows: The author of a proposal must not approve it, so the owner decides. Task P1-38 applies this change and does not start until the owner has written "approved" here (or in `ops/decisions.md`). P1-38 is high risk, so the owner merges it.

## What changes

1. `SceneRenderer.id` narrows from `"canvas" | "pixi" | "three"` to `"canvas"`. Three.js is discarded (D-030). Pixi is removed by P1-37 (the planner's recommendation, owner to confirm). If the owner keeps pixi, the union becomes `"canvas" | "pixi"` and nothing else here changes.
2. `MascotMood` gains five values: `"listen"`, `"think"`, `"smug"`, `"dizzy"`, `"dim"`. It keeps `"awake"` (idle), `"meh"`, `"sad"`, `"sleep"` and `"happy"`. The v8 faces map as follows: idle is `awake`; listening and thinking are new; happy covers the prototype's joy and excited, which differ only in animation strength and the renderer reads the tier from the plan; smug, meh and dizzy (hallucination, D-038) as named; sad is signal lost; dim is the dimmed signal-lost state. The addition is backward compatible: every old value still means what it meant.
3. `SceneRenderer.mount` no longer has to reject when WebGL is missing. The renderer degrades to its own 2D tunnel and mounts. It rejects only when 2D canvas is unavailable. This changes the meaning of the fallback in ADR-003: the fallback to a second renderer disappears, and degrading happens inside the one renderer. The type signature does not change, only the comment.
4. `settings.renderer` in player state narrows from `"auto" | "canvas" | "pixi" | "three"` to `"auto" | "canvas"`. On read, the legacy values `"pixi"` and `"three"` are mapped to `"auto"` (a preprocess step), so `loadState` never treats an old state as corrupt and never backs it up and replaces it (D-011 item 3). The stored `version` stays 1: old data still validates and new writes use only the new values.

## What does not change

- The three hooks `onRouteLaid`, `onSignalArrived` and `onBackwardDone` already match the D-032b order: tunnel lit, then signal arrives at the mascot or dies at the dead neuron, then the pull-out reveal finishes. No new hook is needed.
- No camera, forced-tier or forced-world option is added to `SceneRenderer`. First person and chase, a forced tier and a forced world stage are knobs on the concrete renderer, used by the dev lab page (P1-47). Game code never touches them.
- No world-stage field. The world stage follows `MascotVisual.stage` (5 stages, same thresholds as game core's `STAGE_AT`). See the open question in the final message of the planning session.
- `BatchPlan`, `NetworkVisualState`, `RendererOptions` and `snapshot()` stay as they are.
- The UI keeps its own `MascotMood` type in `app/web/src/components/Mascot.tsx`. Giving the card mascot the v8 faces is UI work (P1-45), not a contract change.

## Why

- The owner approved the v8 prototype as the base (D-039). It is one renderer (canvas 2D plus a WebGL fragment-shader tunnel with a 2D fallback), so the three-variant union and the "reject without WebGL" rule no longer describe the design.
- The v8 mascot has expressions the five-value mood set cannot name (D-038).
- Narrowing `settings.renderer` without a read mapping would risk data loss on the owner's own device, which is the failure D-011 item 3 already warned about.

## Workstreams affected

- renderer: P1-40 to P1-42 build against the new type. P1-36 and P1-37 remove the other variants first.
- ui: P1-14 stops offering a renderer choice and a fallback to a second renderer. P1-45 uses the new moods through its own type.
- core: `DEFAULT_SETTINGS.renderer` stays `"auto"`. A test covers the legacy mapping.
- eval: the conformance kit (`app/packages/renderers/conformance`) checks the single id and the new moods.

## Migration

1. P1-36 and P1-37 remove the three and pixi packages. They leave the frozen contract alone.
2. P1-38 edits the four contract files, adds the legacy mapping test, adds a line to the change log in `docs/architecture/contracts/README.md`, and keeps `npm run ci` green.
3. Nothing is stored anywhere except the owner's own device (private, no deploy), so the legacy mapping is a safety net, not a data migration.

## Risk

- Low for the types. Medium for the settings read path, which is why the task has a failure-path test: a stored state with `renderer: "three"` loads without a notice and reads as `"auto"`.
