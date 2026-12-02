---
id: P1-67
title: Result sheet: every line readable, centred max width on wide screens
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-56, P1-54]
turn_budget: 60
---

From decisions D-059b (findings 1 and 2) and D-060 (item 4), with the measurements in `ops/reviews/P1-56.visual.md`. The visual check found: at 412x915 the rarity line is cut by the CONTINUE button and the caption and explanation lines are not visible; at 1440x900 the explanation shows as a sliced strip of glyphs overlapped by the stats and CONTINUE rows, and the sheet spans the full width with text hugging the left edge.

## Goal

Every line of the result sheet is readable at every size, the sheet never grows past 30 percent of the visible height, and on wide screens it is a centred column of about 640 px.

## Read first

- `ops/decisions.md` (D-059b, D-060), `ops/reviews/P1-56.visual.md`
- `app/web/src/components/ResultCard.tsx`, `app/web/src/play/PlayView.tsx` (the sheet in the dock), `app/web/src/play/play.css`, `app/web/src/styles/game.css`
- `app/web/src/components/game-css.test.ts`, `app/web/src/play/PlayView.test.tsx` (the existing sheet tests from P1-56)
- `docs/demo/hebbel-v8-fly-through.html` (the `.reveal` sheet: type sizes and spacing)

## Allowed files

- `app/web/src/components/ResultCard.tsx`
- `app/web/src/components/components.test.tsx`
- `app/web/src/components/game-css.test.ts`
- `app/web/src/play/play.css`
- `app/web/src/play/PlayView.tsx`
- `app/web/src/play/PlayView.test.tsx`
- `app/web/src/play/PlayIsland.tsx` (dev handle extension only, see criteria)
- `app/web/src/styles/game.css`

## Acceptance criteria

- No overlap by construction: the sheet body (caption, stats, explanation, rarity) and the CONTINUE row are separate flex children of the sheet, the body scrolls or clamps inside its own box, and no absolutely-positioned element covers body text. A structural test asserts this arrangement (the body and the CONTINUE row are distinct children, the body has overflow handling, no text line sits outside the body box).
- Every line readable within the height cap: the sheet stays at most 30 percent of the visible viewport height at 640 and above, at most 36 percent at 640 exactly (the existing `max-height` formula may be kept or tightened), with type sizes and spacing small enough that the caption, the stats row, the dry line, the two explanation lines and the rarity line all render. A CSS test evaluates the formula; a component test asserts every line is present in the rendered markup inside the body box, in order.
- Centred max width: on viewports wider than 640 px the sheet content column is at most 640 px wide and centred; on phones it is full width minus safe-area padding. A CSS test pins the max-width and the centring; the dock itself may stay full width (the network refits above the whole dock either way).
- Dev handle: `window.__hebbelPlay.geometry()` gains the sheet's numbers (content box, body box, CONTINUE row box, and each text line's box) so the corp session can assert in a real browser that no line overlaps another element. Dev only, behind the existing `import.meta.env.DEV` guard, absent from the production build (the existing build test pattern).
- Hallucination keeps its dashed glitch look and signal lost its dotted dim look.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/play`
- `cd app && npm run ci`

## Out of scope

- The mascot, the network fit, the tunnel (P1-68, P1-70), sound, the judge.
