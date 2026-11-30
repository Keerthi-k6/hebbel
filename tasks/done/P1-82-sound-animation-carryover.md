---
id: P1-82
title: Sound and animation carry-over from the v9 page
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-74]
turn_budget: 50
---

Agent: `builder-ui`. Schedule: tonight, wave C (runs beside P1-79: no shared files; it follows P1-74 and P1-76 because all three edit the play styles). Planner amendment: the sound and mascot voice constants are already ported, so the tonight work here is the parity tests plus the motion keyframes; the dependencies on P1-77 and P1-80 are dropped. Keep the real defaults (Kalimba style, the P1-62 sound default); do not copy the page's Retro fallback.

From decision D-065 (item 1: port the v9 page's sound and animations; improvise where needed). Source: the sound engine and keyframes of `docs/demo/hebbel-v9-design.html` — the `@keyframes` block (`cardBob`, `cardSway`, `pulseBtn`, `toastIn`, `sheetIn`, `blink`, `shake`), the `PALETTES` and `VOICES` tables, and the reduced-motion rules.

The v9 sound engine is the v8 design the game already ported (P1-52, P1-58, P1-59, P1-68): the three palettes match `app/web/src/audio/palettes.ts` number for number. So the sound part of this task is parity, not re-porting: pin the constants with table tests and port anything the comparison finds missing (estimate: nothing).

## Goal

The v9 page's motion vocabulary lives in the real styles — the gallery cards bob, the hallucination card sways, notes and toasts slide in, the primary action pulses — every animation is off under Reduce effects and `prefers-reduced-motion`, and the sound constants are pinned to the v9 tables by tests.

## Read first

- `ops/decisions.md` (D-065), `docs/10-locked-theme.md` (the reduced-motion and reduce-effects rules)
- `docs/demo/hebbel-v9-design.html` (the `@keyframes` block, the `PALETTES` and `VOICES` tables, the `@media(prefers-reduced-motion:reduce)` rules, `.reveal .rIcon svg` and `.reveal.hallc .rIcon svg`)
- `app/web/src/styles/game.css`, `app/web/src/styles/global.css`, `app/web/src/styles/theme.css`, `app/web/src/play/play.css` (the current animation and reduced-motion rules)
- `app/web/src/components/motion-props.ts`, `motion-props.test.ts` (the motion on/off plumbing)
- `app/web/src/components/game-css.test.ts` (the CSS test patterns), `app/web/src/components/Mascot.tsx` (read only: the `data-mood` hook the CSS targets)
- `app/web/src/audio/palettes.ts`, `palettes.test.ts`, `app/web/src/play/audio-cues.ts`, `audio-cues.test.ts` (the current sound constants)

## Allowed files

- `app/web/src/styles/game.css`, `app/web/src/styles/global.css`, `app/web/src/styles/theme.css`, `app/web/src/play/play.css`
- `app/web/src/components/game-css.test.ts`
- `app/web/src/components/motion-props.ts`, `app/web/src/components/motion-props.test.ts`
- `app/web/src/audio/palettes.ts`, `app/web/src/audio/palettes.test.ts`
- `app/web/src/play/audio-cues.ts`, `app/web/src/play/audio-cues.test.ts`

## Planner amendments (D-088, binding)

- The sound tests pin only the palette and voice tables. No cue-order assertions: P1-99 and P1-102 own the cue order.
- This task does not touch the tunnel or the mascot arrival.

## Acceptance criteria

- Card life: the static and gallery result cards get the v9 bob (`cardBob`, about 3.4 s, a 2 px rise at the midpoint) on their mascot, and the hallucination card gets the sway (`cardSway`, about 2.6 s, a 4 degree rock) instead. A CSS test asserts both keyframes exist and are applied to the card classes, with the hallucination override winning. Failure path: the test fails if the sway applies to a non-hallucination card.
- Entrances: notes and toasts slide in with the v9 ease (`toastIn` or the equivalent the dock already uses — keep the existing sheet slide from P1-56 and only add what is missing), and the hot primary action pulses (`pulseBtn`) while it is the pending action. A CSS test pins each.
- Reduced motion: a CSS test asserts the reduced-motion block kills every animation this task adds, by name, and that Reduce effects (the `.hb-root` class the components already set) does the same. Failure path: the test fails if any added animation survives either switch.
- Sound parity: table tests pin the three palettes (label, voice, lp, verb, verbDecay, wet, note, decay) and the mood voices against the v9 page's `PALETTES` and `VOICES` constants, value for value. Anything the comparison finds missing is ported; anything that already matches is only pinned. With sound off or no audio context, no behaviour changes (the existing tests keep passing).
- No layout regressions: the animations move at most a few pixels and never move text under a finger or off a 44 px target; the existing geometry and CSS tests keep passing. `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/play web/src/audio`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core and its animations, the frozen contracts (except via a flagged contract-change proposal), Playwright (parked), the Training Party and public rankings backend, the mascot sprites (P1-73), the title screen's own animations (P1-74's title pulse and board transition), new sound styles or cues beyond parity with the v9 tables, the audio engine's architecture.
