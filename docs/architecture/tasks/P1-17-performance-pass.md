---
id: P1-17
title: Performance pass and renderer comparison report
phase: 1
workstream: renderer
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-12, P1-13, P1-14]
turn_budget: 60
---

## Goal

Measure every renderer and the interface, set the fallback thresholds, and give the owner a report to choose a renderer from.

## Read first

- `../adr/003-rendering-abstraction.md`, `../adr/002-frontend-stack.md`

## Allowed files

- `app/tools/perf/**` (new), `ops/perf/**` (reports), the slow-frame thresholds in `app/web/src/`

## Acceptance criteria

- For each renderer at both sizes, on desktop and a throttled mobile profile: frames per second during a frontier batch, worst frame time, memory after seven batches, chunk size.
- Interface bundle size without any renderer.
- Slow-frame fallback threshold set from the data (for example sustained frame time above a budget) and documented.
- A one-page report with screenshots and numbers, ending with the planner's recommendation and leaving the choice to the owner.

## Checks

- Report in `ops/perf/` reviewed by the owner.

## Out of scope

- Art changes.
