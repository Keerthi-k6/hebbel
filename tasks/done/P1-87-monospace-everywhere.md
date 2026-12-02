---
id: P1-87
title: The system monospace everywhere, no sans-serif rule remains
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 30
---

From decision D-073 (item 1). The owner found the fonts differ from the old ones: the landing sections built in P1-72 use a sans-serif. Everything uses the system monospace the game already used: `ui-monospace, SFMono-Regular, Menlo, Consolas, Courier New, monospace`.

## Goal

One font token in the global styles; every surface — landing sections, card gallery, headings, buttons, guide pages, the HUD — renders in the monospace stack, and no rule in `app/web/src` sets a sans-serif family.

## Read first

- `ops/decisions.md` (D-073)
- `app/web/src/styles/global.css`, `theme.css`, `game.css` (the current font rules)
- `app/web/src/components/Landing.tsx` (the P1-72 glass-panel styles ported from the v8 demo, the likely sans-serif source)
- `app/web/src/layouts/SiteCopy.astro`, `app/web/src/pages/how-to-play.astro` (the guide pages)
- `app/web/src/components/game-css.test.ts` (the CSS test patterns)

## Allowed files

- `app/web/src/styles/global.css`
- `app/web/src/styles/theme.css`
- `app/web/src/styles/game.css`
- `app/web/src/components/Landing.tsx`, `app/web/src/components/Landing.test.tsx`
- `app/web/src/components/game-css.test.ts`
- new file: `app/web/src/styles/fonts.test.ts`
- `app/web/src/lab/lab.css` (the two font shorthand lines only, under the D-063/D-066 standing permission: the drawer inherits the token, and the 12 px monospace shorthand uses the token)
- `app/web/src/layouts/SiteCopy.astro`, `app/web/src/pages/how-to-play.astro` (font rules only)

## Acceptance criteria

- One font token (a CSS custom property or a single body rule) carries the monospace stack; every other font-family rule either uses the token or is deleted.
- A test asserts the computed font-family of the body, headings, buttons and card text is the monospace stack (CSS-level assertion in the game-css/fonts test style).
- A test scans every stylesheet and component source under `app/web/src` and fails if any rule sets a sans-serif family (failure path: a planted sans-serif rule fails the scan).
- The landing sections, card gallery, guide pages and HUD render unchanged apart from the font.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/styles web/src/layouts`
- `cd app && npm run ci`

## Out of scope

- The mascot, the renderer, the title screen's board art, any new typeface or web font.
