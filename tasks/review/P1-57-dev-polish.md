---
id: P1-57
title: Dev polish (toolbar off, favicon, page head)
phase: 1
workstream: ui
model: haiku
risk: low
autonomy: L2
depends_on: [P1-14]
turn_budget: 30
---

Agent: `builder-ui`. Small fixes from the owner's play-through of the merged game. Disjoint from every other open task, so it can run at any time.

## Goal

The dev server no longer draws the Astro toolbar over the bottom of the game, the browser stops asking for a missing favicon (the 404 in the console), and the page head has the basics a phone expects.

## Read first

- `app/web/astro.config.mjs`, `app/web/src/pages/index.astro`
- `ops/screenshots/game-play1-412x915.jpeg` (the toolbar at the bottom edge)

## Allowed files

- `app/web/astro.config.mjs` (only the `devToolbar` setting)
- `app/web/public/favicon.svg` (new)
- `app/web/src/pages/index.astro` (head tags only)
- `app/web/src/page-head.test.ts` (new)

## Acceptance criteria

- `devToolbar: { enabled: false }` is set in the Astro config. The `vite` settings (the secret deny list, the dev proxy) are untouched.
- `public/favicon.svg` is a small original icon in the game's look (the green pixel on a near-black square, 32 by 32 view box, a few rects, no text, no external reference). `index.astro` links it with `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`.
- The head also gets `<meta name="theme-color" content="#05080a">` and a short `<meta name="description">` in the copy style (sentence case, dry). The title and the viewport meta stay as they are.
- A Vitest test checks: the config's default export has the dev toolbar off and still carries the proxy and the deny list; `index.astro` contains the icon link, and the file it names exists; the SVG has no `<script>`, no `href` to another origin and is under 2 KB.
- The 404 for `/favicon.ico` also goes away in the browsers that ask for it first: the icon link is enough for Chrome and Safari, and the manual step confirms it.

## Checks

- `cd app && npm run test -- web/src/page-head`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): reload `http://localhost:4321` and see no toolbar at the bottom, a green pixel tab icon and no 404 in the console.

## Out of scope

- The explanation text "Fixture explanation: demo data for local development, not a real reveal". It is expected until real content is published.
- Any app code, the renderer, the layout (P1-56) and the sound (P1-58).
