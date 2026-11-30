---
id: P1-112
title: The batch review's blocking fixes: the recap's Hall of Fame link, and Leave round running the keep path
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-111, P1-110]
turn_budget: 40
---

From the P1-111 batch review (ops/reviews/P1-111.reviewer.md, verdict block, two blocking findings). Both live in the D-094 back-navigation and the D-093 recap work.

## Goal

The recap's "View Hall of Fame" link works, and "Leave round" leaves the round without corrupting the history stack.

## Read first

- `ops/reviews/P1-111.reviewer.md` (the two blocking findings with file and line), `ops/reviews/P1-111.security.md` (context)
- `ops/decisions.md` (D-093, D-094 — the recap and back-navigation specs)
- `app/web/src/play/ShareSection.tsx` (the View Hall of Fame link, around line 267), `share.test.tsx`
- `app/web/src/play/PlayView.tsx` (the leave dialog's go/onKeep/leaveAnswer wiring, around line 248; popstateAction, keepPlaying), `PlayView.test.tsx`
- `app/web/src/styles/game.css` (the body.hb-playing rules hiding .site-copy and locking the scroll, around lines 26-32)
- `docs/demo/hebbel-v9-design.html` (the recap panel's Hall of Fame link behaviour)

## Allowed files

- `app/web/src/play/ShareSection.tsx`, `app/web/src/play/share.test.tsx`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/styles/game.css`
- `app/web/src/components/game-css.test.ts`

## Acceptance criteria

- Finding 1 (the inert Hall of Fame link): clicking "View Hall of Fame" from the recap shows the Hall of Fame — the playing state ends (the hero and panels return, the scroll unlocks) and the page lands on the #hall-of-fame anchor, or the equivalent the design page's recap panel does. The link never dumps the player on the title screen with nothing happening, and never navigates to a hidden target. A test pins the full path (the click leaves the recap state and the anchor is reachable and visible), with a failure path (the old inert behaviour fails).
- Finding 2 (Leave round runs the keep path): "Leave round" leaves the round — it does not push a fresh marked #play history entry. The history marker guard survives: after Leave round, a subsequent Begin training pushes exactly one entry, Keep playing restores the game entry, and a back during a live round still shows the confirmation (never leaves the site). Tests pin: Leave round leaves with no stray entry (failure path: the current crossed wiring fails); the marker guard across a leave-then-begin sequence; and the D-094 tests all keep passing.
- No regression: the rest of the D-094 back-navigation tests, the recap fit tests and the wiring audit's tests keep passing.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/play web/src/components`
- `cd app && npm run ci`

## Out of scope

- The three non-blocking findings (the 56 px extent division, the boundSpan clamp, the comment style — follow-ups), the security part's node:vm note (a follow-up to parse the literals or pin a checksum).
