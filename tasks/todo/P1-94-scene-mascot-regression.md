---
id: P1-94
title: Fix the play scene mascot regression: a solid green square, no face
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-90, P1-91]
turn_budget: 40
---

From decision D-084 (urgent, owner screenshot, reproduced by the corp session: ops/screenshots/game-play29-begin-1s-412x915.jpeg — Begin training, round 2 of 7, the mascot at about 110 CSS px is a solid green square with no eyes and no mouth). It had a face after P1-73 and P1-88 (the 22:25 and 23:10 checks), so it broke in P1-90 (the title mascot and the sprite cell floor), P1-91 (hiding the mascot box while idle) or their merges into renderer.ts.

## Goal

The play scene mascot has its face back at every stage and mood, and renderer draw tests pin it so the parity test's blind spot (grids, not draws) is closed.

## Read first

- `ops/decisions.md` (D-084, and D-079 for the earlier diagnosis pattern)
- `app/packages/renderers/canvas/src/renderer.ts` (drawMascot and the cell floor from P1-88; the P1-90/P1-91 merge points)
- `app/packages/renderers/canvas/src/mascot.ts` (the grids, the blink frames, the mood lookup)
- `app/web/src/components/TitleScreen.tsx`, `Mascot.tsx` (the title sprite path from P1-90 — the shared call path)
- `app/packages/renderers/canvas/src/renderer.test.ts` (the drawn-bbox tests from P1-73/P1-88)

## Likely causes (from D-084, check in this order)

1. The blink frame (eyes shut, no mouth) stays selected and never returns to the open frame.
2. The idle mood (or a tier mood) passes a mood or expression the grid lookup does not know, and the draw falls back to a plain fill.
3. The box P1-91 hides is now drawn as the sprite (a CSS/visibility change leaking into the draw path).

## Allowed files

- `app/packages/renderers/canvas/src/renderer.ts`, `app/packages/renderers/canvas/src/renderer.test.ts`
- `app/packages/renderers/canvas/src/mascot.ts`, `app/packages/renderers/canvas/src/mascot.test.ts`
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx`

## Acceptance criteria

- The cause is found and fixed: the play scene mascot draws its face (at least two separate dark eye cells and one mouth cell) at every stage and in every mood, at 56 CSS px or more.
- Renderer draw tests (D-084's list): a test draws the mascot to a fake surface at stage 0, 1, 2 and 4 in the idle mood and in each tier mood, and asserts at least two separate dark eye cells and one mouth cell are painted and the painted bounding box is at least 56 CSS px; a test that the blink returns to the open frame within a fixed number of frames; a test that the title mascot and the play scene use the same call path. Failure paths: reverting the fix fails the eye/mouth test.
- No regression: the P1-88 parity test, the P1-73 drawn-bbox tests, the P1-90 title sprite tests and the P1-91 shell tests all keep passing.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas web/src/components`
- `cd app && npm run ci`

## Out of scope

- The page shell, the swipe strip, sound, copy.
