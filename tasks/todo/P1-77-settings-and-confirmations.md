---
id: P1-77
title: Settings copy, restart and leave confirmations
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-76]
turn_budget: 50
---

From decision D-065 (item 5: Settings). Source: the settings-and-help table in `ops/design-brief-v9.md` and the settings body of `docs/demo/hebbel-v9-design.html` (`.settings-body`, the `#settings` details, the menu confirmations in the page script). The menu itself is P1-74's; this task owns the drawer copy and the two confirmations.

## Goal

The controls drawer uses the brief's settings copy, and restarting or leaving a run asks first with the brief's exact confirmation lines, in accessible dialogs rather than `window.confirm`.

## Read first

- `ops/decisions.md` (D-065), `CLAUDE.md` (copy style)
- `ops/design-brief-v9.md` (the "Settings and help" table)
- `docs/demo/hebbel-v9-design.html` (`.settings-body`, the `window.confirm` calls in the menu handlers)
- `app/web/src/components/Controls.tsx` (the drawer), `app/web/src/components/components.test.tsx` (its tests)
- `app/web/src/play/PlayView.tsx` (where the drawer and the replay action wire in), `PlayView.test.tsx`
- `app/web/src/play/director.ts`, `app/web/src/game/session/types.ts` (which actions exist: replay, skip, settings)
- `app/web/src/styles/game.css` (dialog and drawer styles)

## Allowed files

- `app/web/src/components/Controls.tsx`
- `app/web/src/components/components.test.tsx` (the Controls tests)
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/styles/game.css`

## Acceptance criteria

- Drawer copy, pinned to the brief: the sound switch row reads "Sound" with its state shown as "Off" or "On"; the reduce-effects row reads "Reduce effects" with the explanation "See the result with less movement. Your score stays the same."; the flight control reads "Skip animation"; the restart action reads "Restart run". The sound-style choice (Kalimba, Glass, Retro) stays. A component test asserts each exact string.
- The two switches the brief does not name — fast mode and wait-for-continue — keep their current labels and behaviour. Dropping them is a scope change and is not done here.
- Restart confirmation: "Restart this run? Your current score will be cleared." with "Keep playing" and "Restart run". Leave confirmation (menu's Back to title, or the brand link, during an active run): "Leave this run? Your current run will be lost." with "Keep playing" and "Leave run". Tests assert all six exact strings.
- The confirmations are small dialogs with focus management: Escape answers Keep playing, the run continues untouched on cancel, and the restart or leave happens only on the confirming action. Failure paths: a test asserts no restart occurs when "Keep playing" is chosen, and that neither confirmation appears when no run is active.
- The round clock keeps running while a confirmation or the drawer is open (no new pause behaviour is added).
- Layout: the drawer and the confirmations fit at 360 and 412 wide with 44 px targets, over the scene, with the glass treatment. `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/play`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (except via a flagged contract-change proposal), Playwright (parked), the Training Party and public rankings backend, the sample fly-through run and its settings rows (deferred with the fly-through decision), the menu dialog (P1-74), the play-state copy (P1-76), the recap (P1-79), sound design changes (P1-82).
