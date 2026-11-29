---
id: P1-89
title: Page shell copied from the design page: hero in flow, panels below, game full screen only while playing
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-74, P1-72]
turn_budget: 80
---

From decision D-077 (owner feedback: the FAQ overlays the hero; the page structure was never specified or tested). Run before any other visual task. The design page structure is `docs/demo/hebbel-v9-design.html` lines 472 to 660 — copy it exactly.

## Goal

One scrolling page like the design page: a fixed full-viewport background layer, the hero as a normal in-flow section at the top, the panels below it in flow, and the game full screen only while a run is in progress.

## Read first

- `ops/decisions.md` (D-077, and D-073 for the fonts)
- `docs/demo/hebbel-v9-design.html` lines 472 to 660 (the shell: the fixed `#game` background layer, the hero section, the main wrap of panels, the dialogs, the body class while playing)
- `app/web/src/pages/index.astro`, `app/web/src/layouts/SiteCopy.astro`, `app/web/src/components/Landing.tsx` (the current shell: the title as a fixed layer, panels scrolling over it)
- `app/web/src/components/TitleScreen.tsx` (the hero content to move into flow), `app/web/src/play/PlayView.tsx` (the phase wiring), `app/web/src/play/title.css`, `app/web/src/styles/game.css`, `global.css`, `theme.css`

## Allowed files

- `app/web/src/pages/index.astro`
- `app/web/src/layouts/SiteCopy.astro`
- `app/web/src/components/Landing.tsx`, `app/web/src/components/Landing.test.tsx`
- `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/play/title.css`
- `app/web/src/styles/game.css`, `app/web/src/styles/global.css`, `app/web/src/styles/theme.css`
- `app/web/src/components/game-css.test.ts`
- new file: `app/web/src/styles/shell.test.ts`
- `app/web/src/play/PlayIsland.tsx` (one line only, under the D-063/D-066 standing permission per D-077 point 1: the fixed scene host gets id="game")

## The structure (from the design page)

1. One fixed full-viewport background layer behind everything (id `game`, z-index 0).
2. The hero is a normal in-flow section at the top of the page, at least 100dvh tall, holding the siteBar (logo, How to play, Hall of Fame, Menu), the wordmark, the headline, the body, the two buttons, the "7 prompts / 25 seconds each" line and the mascot. The circuit board is the hero background only — it must not stay fixed behind the sections.
3. Below the hero, a main wrap of panels in flow: How it works, the cards, Run recap, Hall of Fame, FAQ, then the footer — each panel with an opaque or near-opaque background so nothing shows through.
4. The menu and party dialogs stay `dialog` elements.
5. While a run is in progress, a body class hides the hero and the panels; the game screen fills the viewport (HUD, scene, prompt, answer field) and the page does not scroll.
6. The HUD is not shown on the hero.
7. On finishing or leaving a run, the hero and panels return, scrolled to the top.

## Acceptance criteria (measurable)

- A shell test (CSS-level assertions in the game-css/shell test style, at 360, 412, 1148 and 1440 wide where media queries apply) asserts: no hero element can overlap any panel's box (the hero is in the normal flow, the panels follow it, no fixed or absolute hero rule remains); every panel and the FAQ declare an opaque or near-opaque background; the hero is at least 100dvh; while the playing body class is set the document cannot scroll (overflow hidden) and the panels are not rendered visible; after a run the scroll position resets to 0 (the wiring exists and is tested).
- Failure paths: a planted fixed-position hero rule fails the flow test; a planted translucent panel background fails the opacity test; rendering during a run with the body class absent fails the hidden-panels test.
- The game keeps working at every step: the title's Begin training still starts the run through the existing actions, the recap and Back to title still return to the hero, the chase camera and the HUD are untouched in behaviour.
- The existing title, landing and recap tests are updated to the new shell, not deleted; the crawlable text stays (the SEO tests keep passing).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/pages web/src/layouts web/src/play`
- `cd app && npm run ci`

## Out of scope

- The mascot grids, the chase camera, sound, the panel copy (only the shell and the hiding/scroll wiring change).
