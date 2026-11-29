---
id: P1-71
title: Shine pass: the demo look constants in the real renderer
phase: 1
workstream: renderer
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-70]
turn_budget: 60
---

From decision D-061 (item 3). The owner says the real overview looks dim and grey-blue next to the demo: the demo has bold glowing nodes, gold route lines with a bright signal head and bloom. P1-56 pinned the v7 edge and node constants (`V7_LOOK` in `tiers.ts`); this pass ports the rest of the demo look and pins it with tests. It runs after P1-70 because both edit `renderer.ts`.

## Goal

The real renderer's overview matches the demo's shine: bold glowing nodes, tier-coloured route lines with a bright signal head, and bloom, at v7 brightness (bold and warm, not blown out).

## Read first

- `ops/decisions.md` (D-061), `ops/reviews/P1-56.visual.md`
- `docs/demo/hebbel-v8-fly-through.html` and `docs/demo/hebbel-v7-network.html` (node radius and glow alpha, route width and colour per tier, the signal head, the bloom parameters)
- `app/packages/renderers/canvas/src/tiers.ts` (`V7_LOOK`), `world.ts`, `world.test.ts`, `renderer.ts`, `renderer.test.ts`

## Allowed files

- `app/packages/renderers/canvas/src/tiers.ts`
- `app/packages/renderers/canvas/src/world.ts`
- `app/packages/renderers/canvas/src/world.test.ts`
- `app/packages/renderers/canvas/src/renderer.ts`
- `app/packages/renderers/canvas/src/renderer.test.ts`

## Acceptance criteria

- Node look: radius and glow alpha per node kind ported from the demo, pinned by a test within 10 percent of the demo values (extend the `V7_LOOK` pattern or add a sibling constant block with its own test).
- Route lines: width and colour per tier ported from the demo (gold for the learned route at rest, tier colours as the demo uses them), with a bright signal head travelling the active route; each pinned by a test within 10 percent.
- Bloom: the demo's bloom (glow layers, additive strength) ported with a named constant block pinned by a test; the result stays at v7 brightness (a max-alpha cap per element, named and tested, so nothing is blown out).
- No behaviour change: the geometry, the fit, the mascot and the tunnel are untouched; only colour, width, alpha and glow constants and their drawing change. Reduced motion and the frame budget are unaffected (the frame-budget test still passes).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- renderers/canvas`
- `cd app && npm run ci`

## Out of scope

- The network fit (P1-70), the mascot (P1-68), the web app, the tunnel look.
