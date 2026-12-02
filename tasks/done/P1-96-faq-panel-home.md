---
id: P1-96
title: The FAQ panel on the home page, after the Hall of Fame
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-81, P1-75]
turn_budget: 30
---

From decisions D-083 (the gap) and D-087 (lane A, item 1). The design page has the FAQ as a panel on the home page after the Hall of Fame; the real home page has no FAQ panel (the FAQ lives only on the guide page).

## Goal

A FAQ panel on the home page, after the Hall of Fame, with the eight questions from P1-75 as an expandable list like the design page.

## Read first

- `ops/decisions.md` (D-083, D-087)
- `docs/demo/hebbel-v9-design.html` (the FAQ panel: the expandable list structure and styles)
- `app/web/src/layouts/site.ts` (HOW_TO_PLAY_FAQ, the single copy source from P1-75), `site.test.ts`
- `app/web/src/pages/index.astro` (the panel order: Landing, LandingShare, HallOfFame), `app/web/src/components/HallOfFame.tsx` (the panel pattern)
- `app/web/src/styles/global.css` (the panel styles)

## Allowed files

- `app/web/src/pages/index.astro`
- new files: `app/web/src/components/FaqPanel.tsx`, `app/web/src/components/FaqPanel.test.tsx`
- `app/web/src/components/index.ts` (export lines only)
- `app/web/src/styles/global.css`
- `app/web/src/layouts/site.test.ts` (if the shared-list assertion needs extending)

## Acceptance criteria

- The panel renders after the Hall of Fame with the heading and the eight questions from the shared HOW_TO_PLAY_FAQ constant (never a second copy of the strings), each expandable (details/summary or the design page's mechanism), server-rendered and crawlable.
- The answers stay collapsed by default; the first question opens on tap/click only. A test asserts the eight questions in order, the collapsed default, and the shared-constant derivation with a drift failure path.
- The panel matches the design page's FAQ look on the site's theme variables; the monospace everywhere (D-073).
- The guide page keeps its own FAQ section (both render from the same constant).
- `npm run ci` passes, including the copy parity test (the FAQ strings are already in scope there).

## Checks

- `cd app && npm run test -- web/src/components web/src/pages web/src/layouts`
- `cd app && npm run ci`

## Out of scope

- The guide page, the Hall of Fame, the swipe strip, sound.
