---
id: P2-30
title: The 360 px sheet refit and deterministic e2e days (the two findings from P2-28's run)
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 60
---

From the P2-28 run and D-117's mandate (B-08: the same pass must check the smallest widths; a test per fix). Two findings, both reproducing on the merged dev head, both outside P2-28's files.

## Goal

At 360x640 the network no longer overlaps the sheet after a scored answer, and the play e2e suite runs against a deterministic day regardless of what is published.

## Read first

- `ops/bugs-2026-12-02.md` (B-08 and the closing rules)
- `app/web/src/play/layout.ts` (the refit that sizes the network against the free area)
- `app/e2e/play/sheet.spec.ts` (the failing clause: the network box bottom must sit at or above the sheet content top plus 4 px; instrumented numbers in the P2-28 audit entry)
- `app/e2e/play/helpers.ts`, `app/e2e/play/dev-server.mjs` (the suite's day setup)
- `app/api/src/content/days.ts` (the fixture stands in only when the day would otherwise be missing — the owner publishing 2026-12-02..04 means the dev server now serves the real day)
- `app/api/src/devstub.ts` (the dev-stub judge)

## Allowed files

(Amended by the queue session after the builder's L0 stop: the original list named app/web/src/play/layout.ts, which P1-68/P1-70 moved into the canvas renderer package, and devstub.ts, which nothing in the day-serving path consults. The correct file map, per the builder's verified diagnosis:)

- `app/packages/renderers/canvas/src/layout.ts`, `layout.test.ts` (the refit arithmetic: clampInsets, computeFrame, freeArea)
- `app/packages/renderers/canvas/src/renderer.ts`, `renderer.test.ts` (only if the refit signature needs touching)
- `app/e2e/play/**` (the helpers, dev-server and specs)
- `app/api/src/app.ts`, `app/api/src/app.test.ts` (the dev-only e2e-day pin flag, read from the raw env like ALLOW_FIXTURE_DAY; only when local play is on and ENVIRONMENT is not production)
- `app/api/src/content/days.ts`, `app/api/src/content/days.test.ts` (serving the fixture as today under the pin, even when a published day exists; no production behaviour change — P2-07's production closure stays upstream)
- `app/api/package.json` (the one dev-script line only, granted by the queue session under the D-063/D-066 standing permission: the PIN_FIXTURE_DAY flag needs a carrier to reach the local Worker and the dev script is the only allowed path — the same shape as ALLOW_FIXTURE_DAY beside it; the leak test covers the new flag and asserts the dev script carries it, so no guard is weakened)

## Acceptance criteria

- The 360x640 sheet refit: after a scored answer at 360x640, the network box bottom sits at or above the sheet content top (the sheet.spec clause passes at all four phone sizes). The refit change is the smallest that achieves it (shrink the network to fit the free area above the sheet rather than capping the sheet further); the other sizes and the laptop widths keep their current passing geometry. A unit test covers the refit arithmetic at the smallest width.
- Deterministic e2e days: the play e2e suite runs against a day it controls — for example the dev server pins the fixture day (a dev-only hook in the dev server or the dev stub, never production), or the specs seed and request a fixed day by id. The mascot growth test's seven answers then score as designed again. The pin must not weaken any production guard (the P1-114/P1-120/P2-01/P2-07 tests keep passing). A test covers the pin.
- `npm run test:e2e` fully green in the worktree (all projects), and `npm run ci` passes.

## Checks

- `cd app && npm run test:e2e`
- `cd app && npm run ci`

## Out of scope

- B-09 (P2-29), any production content or judge change, publishing any day, the P2-18 id, any deploy.
