---
id: P1-108
title: Mascot expressions and animations exactly as the reference page, at every model size
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-106, P1-107]
turn_budget: 90
---

From decision D-090 (owner feedback: the mascot does not have the expressions the reference shows; the exact same expressions and animations are wanted). This task runs FIRST in the queue after P1-106 and P1-107 (already building on the same files) and is ALONE on the mascot and renderer files while it runs.

## Goal

Every face the player sees — play screen, cards, title, recap — uses the stage 3 head with the reference page's exact expressions and motion, whatever the player's model size; growth shows as the crown, brightness and glow, never as a lost face.

## Read first

- `ops/decisions.md` (D-090 — the cause and the fix; it replaces the stage 0 and 1 handling of D-084 and the 56 px floor logic for faces)
- `docs/demo/hebbel-terminal.html` (mascotCells at line 664: the stage 3 faces — listen, think with thought dots, joy, excited with sparkles and tongue, smug with half eyes and smirk and gold sparkle, meh, dizzy with spiral eyes and wavy mouth and sweat drop, sad with tear, dim, sleep — each with open, half and shut blink frames; drawMascot at line 1687 and the functions it call: the mood motion, the blink timing, the hop and squash on arrival, the dizzy wobble, the sparkle motion, the breathing)
- `app/packages/renderers/canvas/src/mascot.ts`, `mascot.test.ts` (the current grids, the P1-94 tiny face, the P1-88 parity test)
- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts` (drawMascot, the arrival pose from P1-100)
- `app/web/src/components/Mascot.tsx`, `Mascot.test.tsx` (the card faces, the P1-98 tiny face, the existing parity test)
- `app/web/src/components/ResultCard.tsx` (the card mount and size), `app/web/src/components/TitleScreen.tsx` (the title mascot)

## Allowed files

- `app/packages/renderers/canvas/src/mascot.ts`, `app/packages/renderers/canvas/src/mascot.test.ts`
- `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts`
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/web/src/components/ResultCard.tsx`, `app/web/src/components/components.test.tsx` (the card mascot tests only)
- `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx` (the title mascot only)
- `app/web/src/play/play.css`, `app/web/src/styles/game.css` (the card mascot size rules only)

## Acceptance criteria

- The stage 3 head always: the effective drawing stage is max(player stage, 3) on the play screen, the cards, the title and the recap; the stage 0, 1 and 2 grids stay in the table but are never used for drawing; growth shows as the stage 4 crown, brightness and glow. This replaces the D-084 stage 0/1 handling and the 56 px floor logic for faces (the floor tests are updated to the new rule).
- The expressions: every stage 3 mood from the page — listen, think (thought dots), joy, excited (sparkles, tongue), smug (half eyes, smirk, gold sparkle), meh, dizzy (spiral eyes, wavy mouth, sweat drop), sad (tear), dim, sleep — each with the open, half and shut blink frames.
- The motion: the page's mood motion, blink timing (the open/half/shut sequence and intervals), the arrival hop and squash, the dizzy wobble, the sparkle motion and the breathing, ported exactly from drawMascot and the functions it calls.
- The card mascot: about 66 CSS px (the page uses 60 and 44), not 190.
- The parity test: extracts mascotCells and the motion functions from the page's HTML text and runs them in a sandbox (node:vm), then compares every stage 3 and 4 combination of mood and blink frame cell by cell with the real renderer and the card component, and compares the motion offsets at fixed sample times. A planted off-by-one cell fails it.
- One draw test per tier on the result: the painted eye and mouth cells equal the page's for that tier's mood.
- No regression: the arrival port's tests (hooks, timings, pulse, pull-back) and the tunnel look tests from P1-106 keep passing; reduced motion keeps its calm behaviour.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers web/src/components`
- `cd app && npm run ci`

## Out of scope

- The tunnel palette, density, the answer tag and the end-of-tunnel mascot (P1-106), the card text clipping (P1-107), sound, the page shell.
