---
id: P1-02
title: Network model and training rules
phase: 1
workstream: core
model: sonnet
risk: medium
autonomy: L2
depends_on: [P1-01]
turn_budget: 80
---

## Goal

Build the deterministic network model in `app/packages/game-core/`: topology, the batch planner, the training rules, loss and mascot stage.

## Read first

- `../contracts/renderer.ts`, `../contracts/content.ts` (TIERS), `../adr/008-player-state.md`, `../../10-locked-theme.md`
- `docs/demo/hebbel-v7-network.html` (functions `planBatch`, the backward-pass code, `stageFor`) as the behavioural reference

## Allowed files

- `app/packages/game-core/src/network/**`, its tests, `app/packages/game-core/package.json`

## Acceptance criteria

- `planBatch(dayId, position, tier, state, rulesVersion)` returns a `BatchPlan`; same inputs give the same plan (seeded random, no `Math.random`).
- Route width by tier as in v7 (paths 1, 2, 3, 5, 8; hallucination stops at layer 2 with a dead neuron).
- `applyBatch(state, plan)` returns new state: edge weights grow by `weight * 0.55 + 0.05` (capped at 1), neurons by `weight * 0.4`, a hallucination multiplies its route weights by 0.4; loss multiplied by the tier's loss factor.
- `rebuild(history)` replays history to the same state as applying batches one by one.
- `stageFor(totalPoints)` with thresholds 0, 1, 500, 2000, 6000.
- Tests include the demo round: loss 2.31 falls to about 0.59 (within 0.01), weights stay in 0..1, rebuild equals incremental.
- `rulesVersion` constant exported.

## Checks

- `cd app && npm run ci`

## Out of scope

- Drawing, timers, storage.
