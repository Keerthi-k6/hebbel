# Contract change 4: an optional per-layer hook on BatchHooks

- proposed by: planner, from the owner's playtest (D-047) and the planner's question Q3
- contracts touched: `renderer` (`docs/architecture/contracts/renderer.ts`, `app/packages/contracts/src/renderer.ts`)
- decision: **approved** by the owner on 2026-11-30 (D-048, Q3: "per-neuron notes use contract change 4, an additive optional onLayerLit hook"). Task P1-61 applies it; it is high risk, so the owner merges it. P1-59 uses it and depends on P1-61.

## The gap

The owner wants one sound per neuron connection as the route lights (D-042, the v8 prototype plays a note per path node). `BatchHooks` has three hooks, `onRouteLaid`, `onSignalArrived` and `onBackwardDone`. None says when a layer of the route lights: `onRouteLaid` fires once, after the whole route is lit. The game layer cannot play a note in step with the picture without knowing the renderer's timings, which would break ADR-003 (game logic must not know which renderer runs).

## Proposed change

Add one optional member to `BatchHooks`:

```ts
export interface BatchHooks {
  /**
   * The route lights one segment (one layer to the next) at a time. Called once per segment, in order,
   * at the moment that segment starts to light. See the semantics below.
   */
  onLayerLit?(step: number, steps: number): void;
  onRouteLaid?(): void;
  onSignalArrived?(): void;
  onBackwardDone?(): void;
}
```

Semantics, which the renderer must follow and the conformance checks may test:

- `steps` is the number of segments the renderer lights for this batch, at least 1. For a batch that reaches the output it is the number of layer-to-layer segments of the route (the topology's layer count minus 1 for the demo network). For a dead end it is the number of segments up to the dead layer, so it is smaller. It equals the number of distinct layers that have edges in `plan.activeEdges`.
- `step` is an integer from 0 to `steps - 1`. The hook is called exactly once per step, in strictly increasing order, when the lighting of that segment starts.
- All calls come after `playBatch` starts and before `onRouteLaid`. `onRouteLaid` still fires once after the last segment, so existing callers see no change in the order of their hooks.
- Reduced motion, fast mode and a missing tunnel: the calls still happen once each and in order. The spacing may be very small (under reduced motion the route lights in one move, so the calls come together). A consumer must not assume any spacing between calls.
- A cancelled batch (a newer `setNetwork`, `playBatch` or `dispose`) makes no further calls, as for the other hooks.
- The hook carries no answer, tier or neuron data. The host already holds the `BatchPlan` it passed in.
- A hook that throws must not stop the batch. The renderer catches the error and carries on. (Applying this to the three older hooks is allowed and welcome, but is a renderer change, not part of this contract change.)

## Affected

- contracts: `app/packages/contracts/src/renderer.ts` (the interface, its comment) and `renderer.test.ts` (a type-level test that an object with only the old hooks and an object with the new one are both valid), and the draft `docs/architecture/contracts/renderer.ts`.
- renderer (`app/packages/renderers/canvas/src/renderer.ts`): calls the hook in the route phase. Done in P1-59, not in the apply task.
- web play layer (`app/web/src/play/director.ts` and the audio cues): turns each call into a `neuron` sound. Done in P1-59.
- conformance (`app/packages/renderers/conformance/src/checks.ts`): may gain an optional check of the order and counts. Not required by this change; P1-59 may add it.
- Test fakes and harnesses that implement `BatchHooks` (`app/web/src/play/harness.ts`, the dev lab): unaffected, since the member is optional.

## Migration

Additive and optional. A renderer that never calls it stays conformant, and a caller that never passes it behaves as before. No stored data, no API message and no player state holds a hook. No version bump. If a renderer ever ignores the hook, the only effect is that no per-neuron notes play.

## Alternative

A renderer-local callback passed through `CanvasRendererDeps` from `play/scene.ts`. It needs no contract change but lets the game layer depend on one renderer's detail and would need a note in ADR-003. The owner chose the contract change.

## Checks the P1-61 builder must do

Report these in the final message. Do not edit them; they are outside P1-61's allowed files.

- List every implementor and caller of `BatchHooks` (the renderer, `harness.ts`, the conformance checks, the dev lab) and confirm each still compiles with an optional member added.
