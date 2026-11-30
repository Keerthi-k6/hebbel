---
id: P1-99
title: Chord at the reveal, not at arrival, and no duck on the arrival voice
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 40
---

Agent: `builder-ui`. Step 1 of the arrival port from D-086 and `ops/reviews/arrival-compare.md` (section 4, step 1; differences 6, 7, 16, 21). Director only, no contract change. File-disjoint from P1-100 and P1-101, so the three may run in parallel. P1-102 depends on this task.

## Goal

The arrival voice plays at full gain, and the tier chord (or the dead-end cue) plays at the reveal instead of at arrival. Until P1-102 gives a better moment, "the reveal" is `onBackwardDone`. Afterwards this placement stays as the fallback (see `ops/reviews/contract-change-5.md`, Migration).

## Read first

- `ops/reviews/arrival-compare.md` (sections 1, 2 and 3, items 6, 7, 16, 21; section 4 step 1)
- `ops/decisions.md` (D-086, D-087)
- `app/web/src/play/director.ts` (`batchAudio`, the epoch-end chord near `grew`)
- `app/web/src/play/director.test.ts` (the order tests the report names: boing, chord, voice; the dead end; the strong tiers; whoosh, notes, boing, chord)
- `app/web/src/audio/controller.ts` (`lastChord` and the 1500 ms duck window, read only), `app/web/src/play/audio-cues.ts` (`VOICE_DELAY_S`, read only)
- `docs/demo/hebbel-terminal.html` (T:2524-2526, T:2538-2550, T:2364, T:2367-2371, T:2248-2258)

## Allowed files

- `app/web/src/play/director.ts`
- `app/web/src/play/director.test.ts`
- `app/web/src/play/neuron-gain.test.ts` (only if its hook-order assertions change)

No change in `app/web/src/audio/`, `audio-cues.ts`, the renderer, the contracts, scoring, game-core or the API.

## Acceptance criteria

- Success, at `onSignalArrived`: `setWhooshActive(false)`, `cue("boing")`, then `voice(TIER_MOOD[tier], {delay: VOICE_DELAY_S, paired: true, strong})`. No chord at this point, so the voice is never within the 1500 ms duck window and plays at gain 1.
- Success, at `onBackwardDone`: `cue("chord", {tier})`, once per batch.
- Dead end, at `onSignalArrived`: `setWhooshActive(false)` and `voice("dizzy", {delay: 0, paired: false})`. No boing and no `deadend` cue at this point (reference T:2548: no boing, the dizzy voice at once, unpaired).
- Dead end, at `onBackwardDone`: `cue("deadend")`, once per batch.
- A once-per-batch guard on the chord and the dead-end cue, keyed by the batch, so a second call of the hook, or a later hook added by P1-102, never plays it twice.
- Epoch-end growth: on the last batch of an epoch the batch chord (at `onBackwardDone`) and the growth chord with its `happy` voice (existing code near `grew`) both play, in that order, each once. Neither is lost, neither is doubled.
- No change to scoring, points, stage, the published state or the order of the visual hooks. A director test asserts the published points and stage for a batch are identical to the values before this task (same fixtures).

## Checks

Tests are deterministic: a fake renderer emits the hooks in order, a fake audio records calls with a logical clock, no real timers.

- Order, success: `whoosh, neuron...` (unchanged), `boing`, `voice(mood)` at arrival; `chord` strictly after `onBackwardDone` and never before it. The recorded voice has no chord before it within 1500 ms of the logical clock, so `controller`'s duck gain would be 1 (assert with the real controller if the test file already uses it, otherwise assert that no `chord` call precedes the voice).
- Timing offsets, success, in logical ms from `onSignalArrived`: `boing` 0, `voice` call 0 with `delay` 0.3 s (the sound lands at 300 ms, as T:1639), `chord` at the `onBackwardDone` offset the fake renderer sets (use 3920, an estimate from the report), and the assertion is "chord offset equals the `onBackwardDone` offset", not the number.
- Order, dead end: `voice("dizzy")` at offset 0 with `delay` 0 and `paired` false, no `boing` anywhere, `deadend` at the `onBackwardDone` offset.
- Strong tiers (emergent, frontier): `voice` is called with `strong: true` and the same options as today; slop, baseline and fine with `strong: false`.
- Guard, failure path: calling the fake's `onBackwardDone` twice plays the chord once; a batch that never reaches `onBackwardDone` (cancelled) plays no chord.
- Epoch end: order `boing`, `voice`, `chord(tier)`, `chord(frontier)`, `voice(happy, strong)`, each once.
- With sound off or no audio, no behaviour change and no error (existing tests keep passing).
- `cd app && npm run test -- web/src/play`
- `cd app && npm run ci`
- Corp session visual check (not run by the queue): play the same answer on `docs/demo/hebbel-terminal.html` and on the real game side by side with sound on. The mascot's arrival voice must be as loud as on the page, and the chord must come with the connect-back, not at arrival. Dead end: the dizzy sweep first, no boing, the plucks later. Record the result as the next entry in `ops/decisions.md`.

## Out of scope

- The renderer, the contracts, the sound engine and palettes (identical to the reference, no change).
- Notes during the connect-back and the chord at the true end of the trace (P1-102).
- The forward note count, the whoosh timing and the thinking bloops (report items 11, 19, 20).
- The default sound style (Kalimba stays).
