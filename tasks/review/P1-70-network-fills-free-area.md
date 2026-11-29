---
id: P1-70
title: The network fills the free area on its limiting side
phase: 1
workstream: renderer
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-68]
turn_budget: 60
---

From decision D-059b (finding 4). Measured from the screenshots: on a 412x915 phone the network covers about 58 percent of the free width and 37 percent of the free height; on a 1440x900 laptop about 46 percent of the width and 52 percent of the height. The owner asked for the network to fill the screen. P1-56 kept the demo proportions and centred the box; this task scales the design up until it fills the free area on the limiting side. It runs after P1-68 because both edit `layout.ts`.

## Goal

The network fills the free area on whichever side limits it, at every size, keeping the demo proportions, the centring and the mascot attachment.

## Read first

- `ops/decisions.md` (D-059b), `ops/reviews/P1-56.visual.md`
- `app/packages/renderers/canvas/src/layout.ts`, `layout.test.ts` (the design aspect, the stretch caps, the fit)
- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts` (`refit`, the geometry test aids)
- `docs/demo/hebbel-v8-fly-through.html` (`SIZES`, `LAYER_U`, `LAYER_R`, `MASCOT_U`)

## Allowed files

- `app/packages/renderers/canvas/src/layout.ts`
- `app/packages/renderers/canvas/src/layout.test.ts`
- `app/packages/renderers/canvas/src/renderer.ts`
- `app/packages/renderers/canvas/src/renderer.test.ts`

## Acceptance criteria

- Fill on the limiting side: at each of the P1-56 sizes (360x640, 390x844, 412x915, 450x980, 1024x768, 1280x720, 1440x900, 1920x1080, 1920x600, 2576x801) with both realistic docks, the network's bounding box covers at least 90 percent of the free area's limiting side (width where the width limits, height where the height limits), while the non-limiting side keeps the design proportions (extra space stays as space, no stretch beyond the caps).
- The stretch caps may stay (at most 1.35 times the design spacing in portrait, 1.15 in landscape) but the uniform scale is no longer capped below the fill: the fit scales up until the limiting side is filled, and the caps apply only to the along-axis stretch, not the uniform scale.
- Centred within 3 percent of the free area, the mascot attached (distance to the nearest output neuron at most 1.15 layer gaps), node minimums kept (3.5 px hidden, 5 px input), the keyboard-open case (412x520) still inside the free area at 40 percent height or more.
- The idle sway still fits: the box covers the free area at rest plus sway, as in P1-56.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas`
- `cd app && npm run ci`

## Out of scope

- The mascot sprite and moods (P1-68), the shine pass (P1-71), the web layout.
