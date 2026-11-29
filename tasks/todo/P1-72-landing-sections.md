---
id: P1-72
title: Landing sections below the game: hero, how it works, cards, share, footer
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-19, P1-56]
turn_budget: 60
---

From decision D-061 (item 1). The area below the game is plain unstyled text and links (the P1-19 crawlable block). The demo's hero, how-it-works, card gallery and share-card sections were never built for the real page; the card gallery exists only in the dev lab.

## Goal

Below the game, the page shows the demo's sections on the same deep-space backdrop: a hero heading with a one-line pitch, how it works in three steps, the seven result card types with the real card component, a share card preview, and the footer links, with the crawlable text kept so SEO is not lost.

## Read first

- `ops/decisions.md` (D-061), `docs/10-locked-theme.md` (platform rules, copy style)
- `docs/demo/hebbel-v8-fly-through.html` and `docs/demo/hebbel-v7-network.html` (the section structure, headings, the deep-space backdrop)
- `app/web/src/pages/index.astro`, `app/web/src/layouts/SiteCopy.astro` (the current crawlable block), `app/web/src/layouts/site.ts`, `site.test.ts`
- `app/web/src/components/ResultCard.tsx`, `CardGallery.tsx`, `ShareCard.tsx` (read only: import, do not edit), `app/web/src/styles/global.css`, `theme.css`

## Allowed files

- `app/web/src/pages/index.astro`
- `app/web/src/layouts/SiteCopy.astro`
- `app/web/src/layouts/site.ts`
- `app/web/src/layouts/site.test.ts`
- new files: `app/web/src/components/Landing.tsx` and `app/web/src/components/Landing.test.tsx`
- `app/web/src/styles/global.css`
- `app/web/src/styles/theme.css`

## Acceptance criteria

- Sections, in order below the game: a hero (one heading, one-line pitch), how it works (three steps, one line each), the seven result card types rendered with the real card component (import `CardGallery` or `ResultCard`; do not edit them), a share card preview (the real `ShareCard` component), and the footer links. All on the same deep-space backdrop as the game (no colour seam at the join).
- Crawlable text kept: every section's copy is real text in the served HTML (the section copy can be the crawlable text); the existing SEO tests keep passing, and a static-render test asserts each section's heading and the seven card types appear in the rendered markup.
- Copy style: sentence case for headings and labels, dry and friendly, short sentences, no spaces around dashes or slashes, no estimates without the word estimate. No answers, no game content, no player data in the landing copy.
- The game above is untouched: no change to the play island, the dock, the sheet or the renderer wiring (import paths only where needed).
- `npm run ci` passes, including the production build test (no lab or dev-only code ships).

## Checks

- `cd app && npm run test -- web/src/components web/src/layouts`
- `cd app && npm run ci`

## Out of scope

- The game itself, the renderer, the mascot, the result sheet fixes (P1-67), any new page or route, analytics.
