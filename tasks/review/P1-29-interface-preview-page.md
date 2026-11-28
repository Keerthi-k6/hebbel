---
id: P1-29
title: Interface preview page (dev only)
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-10, P1-28]
turn_budget: 40
---

From decision D-026. The interface components from P1-10 exist, but no page shows them, so the owner cannot review how the interface looks before it is wired into the game in P1-14.

## Goal

A dev-only page that shows the interface shell with fixed fake data, so the owner and the assistant can judge it in a real browser at phone and desktop width.

## Read first

- `ops/decisions.md` (D-019, D-026)
- `app/web/src/components/` (`HebbelRoot`, `PromptCard`, `ResultCard`, `Hud`, `InputBar`, `Controls`, `Mascot`, `ShareCard`, `CardGallery`)
- `app/web/src/components/dev/fixtures.ts`, `app/web/src/pages/dev/renderers.astro` (as fixed by P1-28)

## Allowed files

- `app/web/src/pages/dev/ui.astro` (new)
- `app/web/src/components/dev/**`

## Acceptance criteria

- The page is at `/dev/ui` and uses an Astro React island (`client:only="react"`), the same way P1-28 fixed the gallery.
- It shows the full interface (`HebbelRoot`) driven by fixtures, and the card set (`CardGallery`), covering the main states: a prompt with the timer running, a scored result, a no-signal result, and the share card. Fake data only, no answers.
- It reads well at 390 wide and at 1440 wide, with no horizontal scroll at 390, and the reduced-motion switch works.
- In dev, the console has no error other than a missing favicon.
- The production build holds no code for this page beyond an empty stub, as for the gallery (D-017). A build test says so.
- Text follows the copy style (sentence case, no spaces around dashes or slashes).

## Checks

- `cd app && npm run ci`

## Out of scope

- Wiring the interface to the game core, the API or a renderer (P1-14), and any change to the components themselves other than a bug the page exposes (note it in the final message).
