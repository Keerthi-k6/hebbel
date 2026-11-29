---
id: P1-90
title: Title mascot drawn from the page's fixed title sprite; HUD hidden on the hero
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-89]
turn_budget: 40
---

From decisions D-076 (items a and b) and D-079 (the diagnosis). The corp session's 23:10 visual check found the title mascot renders as a solid green block with scanlines and no face, and the HUD shows over the title screen. Diagnosis: TitleScreen.tsx draws the mascot with mascotCells(stage, idle) at the player's stage, so a new player gets the stage-0 grid (a head with no mouth), and the blink frame removes the only dark cells — a solid block. The design page's title mascot is a different, fixed sprite: head, two eyes, a smile, an antenna, at 100 px or more, independent of the model growth.

## Goal

The title screen shows the page's fixed title sprite with a readable face at every blink frame, and the HUD does not appear until training begins.

## Read first

- `ops/decisions.md` (D-076, D-079)
- `docs/demo/hebbel-v9-design.html` (the title mascot sprite grid and its blink frame)
- `app/web/src/components/TitleScreen.tsx`, `TitleScreen.test.tsx` (the current mascot draw and the CSS blink)
- `app/web/src/components/Mascot.tsx`, `Mascot.test.tsx` (the parity test from P1-88 — the title sprite joins it)
- `app/web/src/play/PlayView.tsx`, `PlayView.test.tsx` (the HUD mounting), `app/web/src/play/title.css`

## Allowed files

- `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx`
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/play/title.css`

## Acceptance criteria

- The title mascot is the page's fixed title sprite, copied cell by cell from the design page (head, two eyes, a smile, the antenna), drawn at 100 CSS px or more, independent of the player's growth stage. The growth ladder stays untouched for the play screen, the cards and the recap.
- The blink frame keeps the mouth (and the eyes read as shut, not as a solid block): a grid test asserts every blink frame of the title sprite still has dark cells for the mouth, and the awake frame has two separate eye cells.
- The parity test from P1-88 covers the title sprite: it parses the design page's title-mascot constants and compares them cell by cell with what TitleScreen draws, with a planted off-by-one failure path.
- The HUD (Score, Round, Pixel charge) does not render while the phase is intro/the hero is shown; it appears when the run starts. A test asserts the HUD's absence on the hero and presence in a round (failure path included).
- The scanline look stays on the title mascot only if the page has it; nothing else on the title changes (wordmark, copy, buttons, circuit board).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/play`
- `cd app && npm run ci`

## Out of scope

- The page shell and the swipe strip (P1-89), the growth-ladder grids, sound, the panels.
