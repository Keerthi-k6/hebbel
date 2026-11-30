---
id: P1-107
title: Result card look: the tier mood face, the mascot at about 66 px, no clipped text
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-98, P1-67]
turn_budget: 60
---

From decision D-089 and `ops/reviews/arrival-visual-compare.md`. This task owns the web half: item 5's card half and item 6.

## Goal

The result card matches the reference: the mascot shows the tier mood face at about 66 CSS px, and every text line is visible with nothing clipped.

## Read first

- `ops/decisions.md` (D-089), `ops/reviews/arrival-visual-compare.md` (items 5 and 6: the card mascot is 190 px with thick shut-eye bars; the explanation line is cut in half at the card bottom edge)
- `docs/demo/hebbel-terminal.html` (the result card: the mascot size and the card layout)
- `app/web/src/components/ResultCard.tsx` (the mascot mount and its mood prop), `components.test.tsx`
- `app/web/src/components/Mascot.tsx` (the mood faces; the shut-eye bars), `Mascot.test.tsx`
- `app/web/src/play/play.css`, `app/web/src/styles/game.css` (the card mascot sizing: the .hb-reveal .hb-mascot rules), `game-css.test.ts`
- `app/web/src/play/PlayView.tsx`, `PlayView.test.tsx` (the sheet body, from P1-67)

## Allowed files

- `app/web/src/components/ResultCard.tsx`
- `app/web/src/components/Mascot.tsx`, `app/web/src/components/Mascot.test.tsx`
- `app/web/src/components/components.test.tsx`
- `app/web/src/components/game-css.test.ts`
- `app/web/src/play/play.css`
- `app/web/src/styles/game.css`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/play/PlayIsland.tsx` (the dev geometry handle's sheet boxes only, if the no-clipping check needs them)

## Acceptance criteria

- The card mood (item 5, card half): the result card mascot shows the tier mood face (emergent excited, fine-tuned happy, frontier smug, baseline and slop meh, hallucination dizzy, signal lost dim), never the shut-eye blink face at the result; a component test pins the face per tier (failure path: the shut-eye face at the result fails).
- The card mascot size: about 66 CSS px (the reference's size), not 190; a CSS/component test pins the rendered size at 360, 412 and 1440 wide.
- No clipped text (item 6): every line of the card is visible — tier, answer, points, caption, explanation, rarity — with nothing cut at the card's bottom edge; a geometry test at 360, 412 and 1440 wide (the dev handle's per-line boxes from P1-67 where the environment allows, plus the CSS structure rules) asserts no line can overflow the body box; a failure path plants a clipping rule and fails.
- The hallucination dashed and signal-lost dotted looks, the P1-67 body/Continue structure and the P1-78 copy are unchanged.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/play`
- `cd app && npm run ci`

## Out of scope

- The tunnel and overview look (P1-106), sound, the page shell, the recap.
