---
id: P1-10
title: Interface shell
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-01]
turn_budget: 90
---

## Goal

Build the interface in `app/web/` as React components (the play page's Astro island) styled with Tailwind CSS v4 and animated with Motion: everything the player sees except the scene.

## Read first

- `../adr/002-frontend-stack.md`, `../contracts/api.ts`, `../contracts/content.ts` (TIERS), `../../10-locked-theme.md`
- `docs/demo/hebbel-v7-network.html` (markup and CSS for HUD, prompt card, input bar, tag, reveal card, gallery, share card, controls)

## Allowed files

- `app/web/src/components/**`, `app/web/src/styles/**`, their tests
- `app/web/package.json`, `app/package-lock.json` (the `motion` dependency only, exact version; owner decision D-006)

## Acceptance criteria

- Components: HUD (model size, today, strip, epoch and batch, loss), prompt card, input bar with conic timer and `no signal. try again` message with shake, answer tag, result card (all tiers, hallucination glitch style, signal lost), card gallery, share card with copy button, controls (replay, skip, fast, reduce effects, wait for continue).
- Props-driven, no data fetching, no renderer imports.
- Copy in sentence case in the source; retro uppercase via CSS only.
- The retro palette, fonts, glow and scanlines are Tailwind design tokens (CSS variables) shared with the renderers.
- Card, tag and counter animations use Motion and switch off under reduced motion.
- Works at 390 by 844 and 1440 by 900; touch targets at least 44 pixels; keyboard operable; `prefers-reduced-motion` respected; screen-reader labels on controls and live regions for results.
- Component tests for card contents per tier, timer states and share text rendering.

## Checks

- `cd app && npm run ci`

## Out of scope

- Wiring to game core and the API (P1-14), the scene.
