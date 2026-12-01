---
id: P1-17
title: Performance pass for the v8 renderer
phase: 1
workstream: renderer
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-14, P1-42, P1-48]
turn_budget: 60
---

Agent: `builder-renderer`.

Changed for the v8 design (D-030, D-039): there is one renderer, so this is no longer a comparison report between variants. It measures the one renderer and its two tunnel versions, sets the slow-frame thresholds from data, and gives the owner numbers for a mid-range phone.

## Goal

Measure the renderer and the interface on a phone-like profile, set the fallback thresholds from the data, and give the owner a short report.

## Read first

- `docs/architecture/adr/003-rendering-abstraction.md` (including the revision note), `docs/architecture/adr/002-frontend-stack.md`
- `ops/decisions.md` (D-038, D-039)
- `app/web/src/play/frame-budget.ts` (from P1-14) and the debug getter from P1-41

## Allowed files

- `app/tools/perf/**` (new)
- `ops/perf/**` (reports)
- `app/web/src/play/frame-budget.ts`

## Acceptance criteria

- For the WebGL tunnel and for the 2D tunnel, at 390 by 844 and 1440 by 900, on desktop and on a throttled mobile profile (CPU slowed four times, an estimate of a mid-range phone): frames per second during a frontier batch and during a hallucination, p50, p95 and p99 frame time, worst frame, memory after seven batches, and the chunk size of the renderer.
- Interface bundle size without the renderer.
- The slow-frame threshold in `frame-budget.ts` is set from the data (for example sustained p95 frame time above a budget for three seconds) and documented in the report. Any figure not measured is labelled an estimate.
- A one-page report in `ops/perf/` with screenshots and numbers, ending with the planner's recommendation and leaving the decision to the owner.

## Checks

- `cd app && npm run ci`
- Manual step for the owner: read the report in `ops/perf/`.

## Out of scope

- Art changes and tunnel motion polish (D-039).
