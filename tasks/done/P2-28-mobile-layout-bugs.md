---
id: P2-28
title: Mobile layout bugs B-04 to B-08: the phone pass at 360, 390 and 430 px (and laptop 1280, 1440)
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 80
---

From decision D-117 and ops/bugs-2026-12-02.md. The owner's phone test found the site does not support a phone properly: uneven buttons, misaligned header, an overlapping note, clipped card text, a chip drawing through text, and general fixed-height and collision problems.

## Goal

The site reads clean on a phone at 360, 390 and 430 px wide and on a laptop at 1280 and 1440 px wide: no uneven wraps, no misaligned rows, no overlaps, no clipped text, no box-through-text, no control bar over content.

## Read first

- `ops/bugs-2026-12-02.md` (B-04 to B-08 and the closing rules)
- `ops/decisions.md` (D-117 — the order and the check widths)
- `app/web/src/styles/**` (global.css, theme.css, game.css, play.css — the layout rules)
- `app/web/src/components/TitleScreen.tsx` (the three buttons, the unavailable note), `Landing.tsx` (the hero), the result card and chip components
- `app/web/src/pages/index.astro`, `app/web/src/layouts/**` (the page shell, the header row)
- `app/e2e/play/geometry.spec.ts` and `sheet.spec.ts` (the existing size checks — extend, do not duplicate)

## Allowed files

- `app/web/src/styles/**` and any style tests
- `app/web/src/components/TitleScreen.tsx` and its test, `Landing.tsx` and its test, the result-card and chip components and their tests
- `app/web/src/pages/index.astro`, `app/web/src/layouts/**` and their tests
- `app/e2e/play/**` (new layout steps at the required widths)

## Acceptance criteria

- B-04: on a phone the three home buttons (Begin training, Watch the fly-through, Training party) wrap evenly and align; the header row (How to play, Hall of Fame, the Hebbel mark, the Menu button) sits on one aligned baseline. A test at 390 px covers the alignment (and the widths 360 and 430 in the e2e pass).
- B-05: the grey note no longer overlaps the mascot; the copy is corrected for the live site (it is not a preview and the game server is there — reword to what is true, for example naming the feature as not available yet, without the preview/server claim). A test covers the no-overlap geometry and the new copy.
- B-06: the signal-tier card no longer clips its last line (the "Solid. A modest weight, a steady signal." line sits inside the card with breathing room). A test covers the card's text containment.
- B-07: the result chip (hallucination, slop) no longer draws a box through the text next to it. A test covers the chip's bounds against its neighbours.
- B-08: the overall pass — at 360, 390 and 430 px wide and at 1280 and 1440 px wide: no fixed heights or widths that break, no text and box collisions, the bottom control bar never over content. The e2e layout steps run at all five widths.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run test:e2e`
- `cd app && npm run ci`

## Out of scope

- The game loop bugs B-01 to B-03 (P2-27), the page bottom B-09 (P2-29), the shareable pixel card (parked — do not build it), any deploy, the P2-18 id.
