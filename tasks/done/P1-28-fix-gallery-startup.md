---
id: P1-28
title: Fix the renderer gallery startup in dev
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-22, P1-27]
turn_budget: 40
---

Found by the first real-browser check of the dev server (decision D-026). `/dev/renderers` shows only its heading and a one-line note. The console says "@vitejs/plugin-react can't detect preamble". Cause: `app/web/src/pages/dev/renderers.astro` loads `components/dev/mount.tsx` with a hand-written dynamic import and `createRoot`, so the page never gets the React plugin's dev startup snippet, which Astro adds only for its own React islands. CI cannot see this, because it never opens a browser.

## Goal

Make the gallery start in the dev server, using Astro's React island so the dev startup code is present.

## Read first

- `ops/decisions.md` (D-026), `ops/screenshots/gallery-1440x900.png` (the broken page)
- `app/web/src/pages/dev/renderers.astro`, `app/web/src/components/dev/`

## Allowed files

- `app/web/src/pages/dev/renderers.astro`
- `app/web/src/components/dev/**`

## Acceptance criteria

- The gallery is rendered as an Astro React island (`client:only="react"` on `RendererGallery`), and the hand-written `mount.tsx` script is removed.
- In dev, `/dev/renderers` shows the variant list, the controls and the readout. The console has no error other than a missing favicon.
- The production build still holds no gallery or renderer code and no route for it beyond the existing empty stub (decision D-017). The existing build test still passes.
- A test guards the cause: the page must not import a `.tsx` module through a plain `<script>`.
- Say in the final message that the owner's browser check, not CI, is what proves the page renders in dev.

## Checks

- `cd app && npm run ci`

## Out of scope

- The renderers themselves, and any change to the Astro config or the dev server settings.
