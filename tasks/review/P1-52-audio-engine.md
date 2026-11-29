---
id: P1-52
title: Audio engine module (port of the v8 sound)
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-14]
turn_budget: 60
---

Agent: `builder-ui`. From the owner's finding that the merged game makes no sound. The v8 prototype has a full Web Audio engine that was never ported. This task ports the engine only, as a small standalone module. Wiring it to the game is P1-58, so this task can run in parallel with the renderer and layout tasks.

## Goal

A small module, `app/web/src/audio/`, that plays the v8 sounds with Web Audio and no sound files: Kalimba as the default style, Glass and Retro as the other two, one note per neuron connection, a completion chord per tier, a dead-end cue, a signal-lost cue, a tunnel whoosh, a short voice per mascot mood and a boing. It starts only after a user gesture, works on iOS Safari, and never throws when audio is missing.

## Read first

- `docs/demo/hebbel-v8-fly-through.html`, the block from `/* ---------- sound: synthesized with Web Audio` to `document.addEventListener("keydown", audioUnlock)` (about lines 1802 to 1999): `AU`, `audioUnlock`, `PALETTES`, `LADDER`, `HALL_LADDER`, `CHORD`, `VOICES`, `makeEngine`, `sfx`, `mascotVoice`, `renderAudio`.
- `ops/decisions.md` (D-042: Kalimba default, three styles, a clear sound per connection)
- `app/packages/contracts/src/renderer.ts` (the `MascotMood` and `TierId` names the cues take)
- `app/web/src/play/director.ts` (read only: `TIER_MOOD` shows which mood each tier gets)

## Allowed files

- `app/web/src/audio/**` (new: engine, palettes, controller, tests, `index.ts`)

## Acceptance criteria

- Public surface, in `app/web/src/audio/index.ts`: `createAudio(deps)` returning `unlock()`, `setEnabled(on)`, `setStyle(name)`, `getStyle()`, `cue(name, options)`, `voice(mood, options)`, `ready()`, `log()` and `dispose()`. `deps` can inject the `AudioContext` constructor, a storage object and a clock, so tests need no browser.
- Cue names: `neuron` (index, tier, pan), `chord` (tier), `deadend`, `lost`, `whoosh` (duration), `boing`, and `voice` by mood. Moods use the contract names (`listen`, `think`, `happy`, `smug`, `meh`, `dizzy`, `sad`, `dim`); v8's `joy` and `excited` become `happy` without and with a strong tier.
- Styles: `kalimba` (default), `glass`, `retro`, with the palette numbers from v8. An unknown or missing stored style falls back to Kalimba. The style is stored under its own key, `hebbel.sound.style`, in the injected storage. On or off is not stored here: it comes from the player settings (`settings.sound`) through `setEnabled`, so no player-state contract change is needed. A storage that throws must not break anything.
- Notes: a rising major pentatonic ladder from C5 for a normal route, a falling ladder for a dead end, and a queue that keeps at least 70 ms between connection notes, as in v8. Every cue stays between about 400 Hz and 4 kHz (phone speakers), through the v8 chain: high-pass, low-pass, limiter and a code-made reverb.
- Gesture rule: nothing is played before a user gesture. `unlock()` creates one `AudioContext` on the first call, plays the silent one-sample buffer, and calls `resume()`. A helper `attachGestureUnlock(target)` listens to `pointerdown`, `pointerup`, `touchend`, `click` and `keydown`, keeps trying until the context reports `running`, then removes its listeners. It also resumes on `visibilitychange` and when the context reports `interrupted` or `suspended`, which iOS does after a call or a lock. The cues are logged with `played: false` when the context is not running.
- Voices: rate-limited to one per 400 ms unless paired with a boing, skipped while the whoosh is at its peak (`setWhooshActive(on)`), and ducked under a chord that played in the last 1500 ms, as in v8.
- The log keeps the last 300 events (`t`, `kind`, `name`, `palette`, `played`, optional `skipped` or `error`) so the order can be checked without hearing it.
- It never throws: no `AudioContext`, a constructor that throws, `resume()` rejecting, a node method missing (`createStereoPanner`) and a failed `close()` are all swallowed. After `dispose()` every call is a no-op.
- Tests (Vitest, a fake `AudioContext`): no cue plays before `unlock()`; `unlock()` twice makes one context; `setEnabled(false)` stops all cues; the 70 ms spacing for a burst of 10 neuron cues; the falling ladder for `hall`; an unknown style falls back to Kalimba; a storage that throws; no `AudioContext` at all; `resume()` rejecting; the voice rate limit; the whoosh skip; the log length cap; a hostile cue (NaN index, unknown tier) is ignored. At least one failure path per rule.
- No new dependency. Comments and names follow `CLAUDE.md` (no `any` without a reason, `unknown` narrowed).

## Checks

- `cd app && npm run test -- web/src/audio`
- `cd app && npm run ci`

## Out of scope

- Wiring to the director, the controls drawer and the renderer hooks (P1-58), per-neuron timing from the renderer (P1-59).
- The offline level render (`renderAudio`). Keep the palette numbers so a later task can add it; do not port it now.
- Any change to the player-state contract or to `game-core`.
- No manual step: the sound is first heard in P1-58.
