---
id: P1-14
title: Web app integration
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-03, P1-04, P1-08, P1-10, P1-11, P1-21, P1-23, P1-25]
turn_budget: 100
---

## Gate

Do not start this task until decision D-019 in `ops/decisions.md` has `status: answered` with an answer that says the frontend is approved. The owner reviews the interface shell and each renderer in a real browser first. Everything else in the queue keeps going in the meantime.

## Goal

Wire the interface, game core, the API and the renderers into the playable game in `app/web/`.

## Read first

- `../00-overview.md` (what happens on one answer), all contracts, `../adr/003-rendering-abstraction.md`, `../adr/008-player-state.md`

## Allowed files

- `app/web/src/**` except `components/`, `styles/` (owned by P1-10; small prop changes allowed with a note) and the SEO pages and layouts (owned by P1-19), `app/web/astro.config.mjs`

## Acceptance criteria

- (D-029) The web app on port 4321 reaches the API on port 8787 in dev through a proxy in the Astro dev server, so the browser makes same-origin requests and no CORS headers are needed. `app/web/astro.config.mjs` is already in this task's allowed files.
- (D-011) When the server marks a `no_signal` as `judge_unavailable` or `budget_exhausted`, the player can skip that prompt with no training and no streak loss, instead of waiting for the timer to store a timeout and an unfair zero. A test covers both reasons.
- Typed API client for every endpoint; session id created and stored; errors and `rate_limited` handled gracefully.
- Round flow driven by the game-core state machine; each scored answer becomes `planBatch`, `playBatch`, card, continue.
- Renderer selection: `?renderer=`, then the saved setting, then the default; dynamic import per variant; automatic fallback to canvas on mount failure or sustained slow frames, remembered in settings.
- Fast mode, skip, reduce effects, wait for continue, reduced motion all work.
- Share: text copy and the snapshot image; challenge link landing shows the challenger's strip and compares at the end.
- Reload mid-round resumes correctly.
- `npm run dev` gives a full playable round locally against the local API and the fixture judge (or Groq when a key is set).

- When a `no_signal` is marked `judge_unavailable` or `budget_exhausted`, the player can skip that prompt with no training and no streak loss (D-011).

## Checks

- `cd app && npm run ci`, a manual full round at both sizes recorded in the audit entry.

## Out of scope

- End-to-end test automation (P1-16), performance tuning (P1-17).
