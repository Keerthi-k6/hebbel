# Contract change 5: optional trace hooks on BatchHooks (the connect-back)

- proposed by: planner, from the owner's D-086 direction (port the reference connect-back exactly) and `ops/reviews/arrival-compare.md` (items 7, 8, 9, 10, 16)
- contracts touched: `renderer` (`docs/architecture/contracts/renderer.ts`, `app/packages/contracts/src/renderer.ts`)
- decision: **approved** by the planner on 2026-12-01, on the basis of D-086 (the owner asked for the reverse pulse with its sounds) and the model of contract change 4. Task P1-101 applies it; it is high risk, so the owner merges it. P1-102 uses it and depends on P1-101. The owner is asked to confirm the hook shape, the `pan` argument above all (see the owner question in the planner's final message for this batch).

## The gap

In the reference page (`docs/demo/hebbel-terminal.html`, `revealConnection`) the connect-back is one eased pulse that runs from the mascot back to the input. Each neuron it reaches rings, sparks and plays a rising note (`traceNode`, T:2296-2326). A dead end fizzles and plays the dead-end cue (T:2364). At the end of a successful trace the tier chord plays (T:2367-2371).

`BatchHooks` has four hooks. None says when the pulse reaches a neuron, when it fizzles, or when it ends. `onBackwardDone` fires after the pull-out settles, about 770 ms (estimate) after the last wave, and carries no timing of the trace. The game layer cannot play the notes in step with the picture without knowing the renderer's timings, which would break ADR-003 (game logic must not know which renderer runs).

## Proposed change

Add three optional members to `BatchHooks`:

```ts
export interface BatchHooks {
  onLayerLit?(step: number, steps: number): void;
  onRouteLaid?(): void;
  onSignalArrived?(): void;
  /**
   * The connect-back pulse reaches one point of its path. Points run from the mascot (a batch
   * that reaches the output) or from the dead neuron (a dead end) back to the input.
   */
  onTraceNode?(index: number, count: number, pan: number): void;
  /** A dead end only: the pulse gives out. Once, after the last onTraceNode. */
  onTraceFizzle?(): void;
  /** The pulse has finished its run. Once per batch, after the last onTraceNode. */
  onTraceDone?(): void;
  onBackwardDone?(): void;
}
```

Semantics, which the renderer must follow and the conformance checks may test:

- `count` is the number of points on the reverse path, at least 2. For a batch that reaches the output it is the mascot point plus one point per layer on the route (6 for the default topology `[7,10,10,6,3]`). For a dead end it is the dead neuron plus one point per layer back to the input (3 for a dead end in layer 2).
- `index` is an integer from 0 to `count - 1`, strictly increasing, at most once each. Index 0 is called when the pulse starts. For a batch that reaches the output every index is called. For a dead end the calls stop at the fizzle, so the last index is never called (the reference makes no note at the last neuron of a dead end).
- `pan` is a number from -1 to 1: the horizontal position of that point on screen, left to right. It is a hint for stereo placement and carries no game data. A renderer with no position (no scene) passes 0.
- `onTraceFizzle` is called at most once, and only when the plan does not reach the output. It comes after the last `onTraceNode` and before `onTraceDone`.
- `onTraceDone` is called exactly once per batch that plays a trace, after every `onTraceNode` and after any `onTraceFizzle`, and before `onBackwardDone`. In the reference the chord plays at this moment.
- All calls come after `onSignalArrived` and before `onBackwardDone`. `onBackwardDone` still fires once, last, so existing callers see no change in the order of their hooks.
- Reduced motion, fast mode and a missing tunnel: every call still happens, once and in order. The spacing may be very small. A consumer must not assume any spacing between calls.
- A cancelled batch (a newer `setNetwork`, `playBatch` or `dispose`) makes no further calls, as for the other hooks.
- The hooks carry no answer, tier or neuron identity. The host already holds the `BatchPlan` it passed in.
- A hook that throws must not stop the batch. The renderer catches the error and carries on.

## Affected

- contracts: `app/packages/contracts/src/renderer.ts` (the interface and its comments) and `renderer.test.ts` (a type-level test that an object with only the old hooks and an object with the new ones are both valid), and the draft `docs/architecture/contracts/renderer.ts`.
- renderer (`app/packages/renderers/canvas/src/renderer.ts`): plays the reverse pulse and calls the hooks. Done in P1-102, not in the apply task.
- web play layer (`app/web/src/play/director.ts`): turns the calls into `neuron`, `deadend` and `chord` cues. Done in P1-102.
- conformance (`app/packages/renderers/conformance/src/checks.ts`): may gain an optional check of the order and counts. Not required by this change; P1-102 may add it.
- Test fakes and harnesses that implement `BatchHooks` (`app/web/src/play/harness.ts`, `app/web/src/lab/fakeRenderer.ts`): unaffected, since the members are optional.

## Migration

Additive and optional. A renderer that never calls the hooks stays conformant, and a caller that never passes them behaves as before. No stored data, no API message and no player state holds a hook. No version bump.

Unlike contract change 4, ignoring these hooks is not only silent: the chord and the dead-end cue move to them. So the director keeps a fallback: if `onTraceDone` (success) or `onTraceFizzle` (dead end) did not fire for a batch, it plays the chord or the dead-end cue at `onBackwardDone`, once per batch, guarded so it never plays twice. P1-99 puts that placement in before the hooks exist, and P1-102 keeps it as the fallback. A renderer that ignores the hooks therefore still plays its chord, late, and loses only the per-neuron notes of the connect-back.

## Alternative

1. Leave `pan` out and let the director sweep it from `index / count`, as it does for `onLayerLit`. It keeps the rule from contract change 4 that a hook carries no neuron data, and the pan would only approximate the picture. The reference pans from the neuron's screen x (T:2296-2298), so the planner chose to pass it. The pan is a renderer-derived presentation value, not game data, but it is a step away from the contract change 4 rule. The owner can pick the sweep instead, at the cost of a small parity gap, and P1-101 and P1-102 drop the argument.
2. One hook with a union event argument (`onTrace({kind, ...})`). Fewer members, but a union in a frozen contract and harder to test. Not chosen.
3. A renderer-local callback through `CanvasRendererDeps`. It needs no contract change but ties the game layer to one renderer. Not chosen, as in contract change 4.

## Checks the P1-101 builder must do

Report these in the final message. Do not edit them; they are outside P1-101's allowed files.

- List every implementor and caller of `BatchHooks` (the renderer, `app/web/src/play/harness.ts`, `app/web/src/lab/fakeRenderer.ts`, `app/web/src/lab/labController.ts`, `app/web/src/lab/hookLog.ts`, the conformance checks) and confirm each still compiles with three optional members added.
