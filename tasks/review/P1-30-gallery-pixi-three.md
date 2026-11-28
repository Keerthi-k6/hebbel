---
id: P1-30
title: Show the pixi and three renderers in the gallery
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-12, P1-13, P1-28, P1-31]
turn_budget: 30
---

From the first frontend review (D-027, `ops/frontend-review-1.md`). The pixi and three packages have merged, but the gallery still lists them as "not built yet", because `variants.ts` has `load: null` for both and the web package depends only on the canvas renderer.

## Goal

Make all three renderers selectable in `/dev/renderers`, so the owner can compare them in a real browser.

## Read first

- `ops/frontend-review-1.md`
- `app/web/src/components/dev/variants.ts` and its test
- `app/packages/renderers/pixi/` and `app/packages/renderers/three/` (their exported `createRenderer`)

## Allowed files

- `app/web/src/components/dev/variants.ts`, `app/web/src/components/dev/variants.test.ts`
- `app/web/package.json` (workspace dependencies on the two renderer packages only)
- `app/package-lock.json` (the two workspace links only)

## Acceptance criteria

- `pixi` and `three` have a dynamic import of their package's `createRenderer`, inside the arrow function, so nothing loads until the visitor picks the variant. Their buttons are enabled.
- The web package declares the two workspace dependencies the way it does for the canvas renderer. No new third-party package is added.
- If a renderer fails to mount (for example no WebGL), the gallery shows the error in its status line and stays usable.
- The production build still holds no gallery or renderer code, as before (D-017). The existing build test passes.
- Say in the final message that only a real-browser check proves that each variant draws.

## Checks

- `cd app && npm run ci`

## Out of scope

- The renderers themselves.
