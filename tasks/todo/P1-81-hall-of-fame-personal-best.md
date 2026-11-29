---
id: P1-81
title: Hall of Fame: personal best on this device
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-79, P1-80]
turn_budget: 40
---

From decision D-065 (item 5: Hall of Fame with personal best on this device only; item 6: public rankings render as unavailable). Source: the `#hall-of-fame` section of `docs/demo/hebbel-v9-design.html` (the table, the `.personal-line`, `recordBest()`) and the Hall of Fame table in `ops/design-brief-v9.md`.

Planner's note on the stored shape: the personal best is derived, not stored — the maximum `points` over the finished days in the local player state. No player-state contract change and no new storage key. The brief's comparability rule ("Keep scores comparable by prompt set and scoring version") cannot be met from the stored shape: `DayRecord` keeps no prompt-set or scoring version, and adding one is a player-state contract change. That part is an L0 question for `ops/decisions.md`, not something this task does.

Agent: `builder-ui`. Schedule: later.

## Goal

The Hall of Fame section shows the personal best on this device, derived from the stored history, with the public board rendered as unavailable, and the recap's "View Hall of Fame" link lands on it.

## Read first

- `ops/decisions.md` (D-065), `CLAUDE.md` (copy style)
- `ops/design-brief-v9.md` (the Hall of Fame table)
- `docs/demo/hebbel-v9-design.html` (the `#hall-of-fame` markup, `.personal-line`, `recordBest()`)
- `app/web/src/components/Landing.tsx`, `Landing.test.tsx` (the section shell from P1-80)
- `app/web/src/play/personal-best.ts`, `personal-best.test.ts` (P1-79's helper: import, do not edit)
- `app/web/src/pages/index.astro` (the hydration directive), `app/web/src/play/saved.ts` (the storage reader)

## Allowed files

- new files: `app/web/src/components/HallOfFame.tsx`, `app/web/src/components/HallOfFame.test.tsx`
- `app/web/src/components/Landing.tsx`, `app/web/src/components/Landing.test.tsx` (the section wiring only)
- `app/web/src/pages/index.astro` (the client directive only)

## Acceptance criteria

- Personal line, pinned to the brief and the page: the label "Personal best on this device" with the value "{score} / 700" when a finished run exists, and "Finish a run to set your first score." when none does. The value always comes from the derived helper (the maximum day score in the stored history), never from a payload or a new storage key. Tests cover both states, a 700 and a zero run, and the failure path: a corrupt or missing state reads as no run and never throws.
- Board unavailable: the table keeps its Rank · Player · Score columns and the row "Public rankings are unavailable in this preview." — no post-score flow, no display names, no opt-in, no network call. A test asserts the exact row string and that no fetch is made.
- Hydration: the personal line is a small client-side island (the pattern the landing share section already uses), so the static HTML stays crawlable and the value fills in on the device. A test asserts the served markup contains the section's static copy without the value.
- The recap's "View Hall of Fame" link (P1-79) lands on this section's anchor. The sample fly-through stays outside the board (no sample data appears in it).
- Copy style: sentence case, no spaces around dashes or slashes. `npm run ci` passes, including the production build test.

## Checks

- `cd app && npm run test -- web/src/components`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (the player-state schema is never edited; per-set comparability and any stored-shape change are L0 questions for `ops/decisions.md`), Playwright (parked), the Training Party and public rankings backend (deferred with D-065 item 6), the landing section structure (P1-80), the in-game recap (P1-79), sound (P1-82).
