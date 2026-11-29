---
id: P1-58
title: Wire the sound into the game (cues, mood voices, sound and style controls)
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-52, P1-54, P1-56]
turn_budget: 80
---

Agent: `builder-ui`. From the owner's finding that the real game makes no sound. P1-52 ports the engine; this task makes the game use it. It edits the play island and the controls drawer, so it runs after P1-54 and P1-56.

## Goal

The player hears the v8 sound design in the real game: a whoosh as the tunnel rushes, a chord per tier when the signal arrives, a dead-end cue for a hallucination, a signal-lost cue, a short voice per mascot mood, and a Sound on/off switch and a style choice in the controls. Nothing plays before the first tap, and a missing or blocked audio never breaks the game.

## Read first

- `ops/decisions.md` (D-032b, D-040, D-042)
- `app/web/src/audio/` (from P1-52), `docs/demo/hebbel-v8-fly-through.html` (where `sfx(...)` and `mascotVoice(...)` are called)
- `app/web/src/play/director.ts` (`startBatch` passes only `onBackwardDone` today; `TIER_MOOD`; `setMascot`; the epoch end), `PlayIsland.tsx`, `PlayView.tsx`
- `app/web/src/components/Controls.tsx`, `components.test.tsx`
- `app/packages/contracts/src/renderer.ts` (`BatchHooks`: `onRouteLaid`, `onSignalArrived`, `onBackwardDone`)
- `app/web/src/game/session/types.ts` (`Settings`, `sound`)

## Allowed files

- `app/web/src/play/director.ts`, `director.test.ts`, `PlayIsland.tsx`, `PlayView.tsx`, `PlayView.test.tsx`, a new `app/web/src/play/audio-cues.ts` and its test
- `app/web/src/components/Controls.tsx` and the Controls tests in `components.test.tsx`
- `app/web/src/audio/**` (small adaptations only, if the wiring needs one)

No contract change. The per-neuron notes need a per-layer cue from the renderer and are P1-59.

## Acceptance criteria

- The director takes an optional `audio` dependency (an interface with `cue`, `voice`, `unlock`, `setEnabled`, `setStyle`), so director tests use a fake. The director never imports the Web Audio engine itself.
- Mapping, from the three existing hooks and the session events (each with a test on a fake audio):
  - `onRouteLaid`: the tunnel whoosh starts (`whoosh`, duration from the tier's flight time, or a default of about 1800 ms, estimate).
  - `onSignalArrived`: the whoosh ends; a boing, then the tier chord (`chord`) for a scored answer, or `deadend` for a hallucination (`plan.reachesOutput` false); then the mood voice for `TIER_MOOD[tier]` about 0.3 s later, as v8 does.
  - A timeout card: `lost`. A judge-rested hold and a no-signal reply: no sound (the judge says "no signal. try again" quietly).
  - The prompt appears: voice `listen`. Judging: voice `think`. Both are rate-limited by the engine.
  - A growth at the epoch end: the frontier chord with the happy voice.
  - Skip, fast mode and replay: skip cuts the whoosh and any queued cue; fast mode plays the same cues at the faster pace; replay plays the same cues again. Reduce effects does not mute sound (they are separate switches).
- Controls: a "Sound" switch and a "Sound style" choice (Kalimba, Glass, Retro; Kalimba first and default) in the drawer, at least 44 px targets, labelled in sentence case. The switch writes `settings.sound` through `controller.setSettings`. The style writes through the audio module (its own storage key). Both survive a reload.
- Unlock: `PlayIsland` attaches the gesture unlock on mount, so the first tap (Start) unlocks audio, including on iOS Safari. No cue is audible before that tap. The first Start tap must also play the `listen` voice of the first prompt (the tap and the unlock are the same gesture).
- Default: the setting stays as game-core defines it (`sound` false) until the owner answers question Q2. The switch must therefore be easy to find: it is the first item in the drawer. If Q2 is answered "on for new players", that is a small separate change in `game-core` and is not done here.
- Never throws: with no `AudioContext`, a blocked context or a failing cue the game plays on in silence, and a test with a throwing fake audio shows the director still reaches the card.
- Dev only: `window.__hebbelAudio` exposes `log()` and `ready()` (absent from the production build, with a build test) so Playwright (P1-60) can check the order of the cues without hearing them.
- Existing director, play and controls tests keep passing. At least one failure path per mapping rule.

## Checks

- `cd app && npm run test -- web/src/play web/src/components web/src/audio`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue), on a phone (iOS Safari and Android Chrome if possible) and on a laptop: open Controls, switch Sound on, tap Start. Hear the face voice, the whoosh in the tunnel, the chord and a voice at the pixel, the dead-end cue for a made-up answer, and the lost cue when the timer runs out. Try the three styles. Reload and see that Sound and the style stayed. Put the phone on silent: iOS Web Audio may stay quiet on the silent switch (a platform limit, note what you hear).

## Out of scope

- The per-neuron note for each connection as it lights (P1-59).
- Changing the engine's palettes or adding sounds, a mute shortcut outside the drawer, haptics.
- The default value of `settings.sound` (Q2).
