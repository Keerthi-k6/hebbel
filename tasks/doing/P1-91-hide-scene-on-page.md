---
id: P1-91
title: The network and mascot box hidden while the hero and panels show; hero layers clipped
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-89, P1-90]
turn_budget: 40
---

From decision D-081 (owner screenshot: the network shows behind and between the landing panels, nodes poke above the first panel, a pink chevron and the dark mascot box leak into How it works). In the design page the idle page has no network behind the panels: the scene is a plain dark layer, the circuit board belongs to the hero only, and the panels sit over that plain dark background.

## Goal

While the hero and panels show, the scene host shows no network and no mascot; the hero's background layers clip to the hero box; the first frame of play fades the scene in.

## Read first

- `ops/decisions.md` (D-081, and D-077 for the shell)
- `docs/demo/hebbel-v9-design.html` (the idle page: the plain dark scene layer; the `.wrap .panel` rule near line 299)
- `app/web/src/play/PlayView.tsx` (the playing body class and the title-to-play transition), `app/web/src/play/PlayIsland.tsx` (the `#game` scene host, read only)
- `app/web/src/play/title.css` (the hero layers: the board, the mascot pad, the pink trace end), `app/web/src/styles/game.css` (the shell rules from P1-89)
- `app/web/src/styles/shell.test.ts` (the shell test patterns)

## Allowed files

- `app/web/src/styles/game.css`
- `app/web/src/play/title.css`
- `app/web/src/styles/shell.test.ts`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx`

## Acceptance criteria

- While the body is not in the playing class and no title-to-play transition is running, the scene host (`#game` / `.hb-scene`) does not show the network or the mascot: visibility hidden or opacity 0, with the transition, so the first frame of play fades the scene in (never a hard pop; Reduce effects removes the transition as the global rules already do).
- The hero background layers (the circuit board, the mascot pad, the pink trace end) are clipped to the hero box: overflow hidden and isolation isolate on the hero, so nothing leaks into the panels below.
- The panels keep an opaque background (or the page's transparent-panel style over a plain dark layer) — never over the live scene.
- Tests, at 360, 412, 1148 and 1440 wide: with the page idle, the computed visibility or opacity of the scene host is hidden; the hero has overflow hidden; no hero layer can extend below the hero's bottom edge (the positioning rules make it impossible, asserted structurally). Failure paths: a planted visible-while-idle scene rule fails the idle test; a planted unclipped hero layer fails the clip test.
- The game keeps working: Begin training fades the scene in with the run, the playing class behaviour from P1-89 is unchanged, the chase camera and the recap are untouched.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/styles web/src/components web/src/play`
- `cd app && npm run ci`

## Out of scope

- The scene's drawing, the mascot grids, the chase camera, sound, the panel copy.
